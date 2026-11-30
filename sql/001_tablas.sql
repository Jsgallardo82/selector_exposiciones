-- Tablas de exposiciones para Supabase.
-- Pégalo en el SQL Editor y ejecútalo una vez.
-- Se puede volver a correr: no duplica clases, estudiantes ni políticas.
--
-- El administrador entra con correo y contraseña (Authentication).
-- Después de crear ese usuario, registra su fila con el insert del final.
-- Los estudiantes no tienen usuario de Authentication: entran con la cédula
-- si está en estudiantes. Sus nombres y cédulas van en sql/002_estudiantes.sql,
-- que no se sube al repositorio.
-- Cada tema tiene un solo campo de presentación (enlace o archivo).
-- Lo publica el capitán de ese tema.

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nombre text,
  creado_en timestamptz not null default now()
);

create or replace function public.es_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins where user_id = auth.uid()
  );
$$;

create table if not exists public.clases (
  id text primary key,
  etiqueta text not null,
  cupo_defecto integer not null default 6 check (cupo_defecto between 1 and 30)
);

create table if not exists public.estudiantes (
  cedula text primary key check (cedula ~ '^[0-9]{5,12}$'),
  clase_id text not null references public.clases (id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) > 0)
);

create table if not exists public.grupos (
  id uuid primary key default gen_random_uuid(),
  clase_id text not null references public.clases (id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) > 0),
  limite integer not null default 6 check (limite between 1 and 30),
  color text not null default '#1e6b52',
  token text not null unique check (token ~ '^[a-z0-9-]{4,40}$'),
  cerrado boolean not null default false,
  nota_grupal numeric(3, 1) check (nota_grupal is null or nota_grupal between 0 and 5),
  presentacion text,
  orden integer not null default 0,
  creado_en timestamptz not null default now()
);

create table if not exists public.grupo_miembros (
  grupo_id uuid not null references public.grupos (id) on delete cascade,
  cedula text not null references public.estudiantes (cedula) on delete cascade,
  rol text not null default 'integrante' check (rol in ('capitan', 'integrante')),
  nota numeric(3, 1) check (nota is null or nota between 0 and 5),
  orden integer not null default 0,
  primary key (grupo_id, cedula)
);

-- Una persona solo puede estar en un grupo.
create unique index if not exists grupo_miembros_una_cedula
  on public.grupo_miembros (cedula);

-- Un grupo solo tiene un capitán.
create unique index if not exists grupo_miembros_un_capitan
  on public.grupo_miembros (grupo_id)
  where rol = 'capitan';

create index if not exists grupos_clase_orden
  on public.grupos (clase_id, orden);

create index if not exists estudiantes_clase
  on public.estudiantes (clase_id);

alter table public.grupos add column if not exists presentacion text;

alter table public.grupos drop constraint if exists grupos_presentacion_formato;
alter table public.grupos add constraint grupos_presentacion_formato check (
  presentacion is null
  or (
    char_length(presentacion) <= 500
    and (
      presentacion ~ '^https://[^[:space:]]+$'
      or presentacion ~* ('^' || id::text || '/[^/[:space:]]+\.(pdf|ppt|pptx|doc|docx)$')
    )
  )
);

comment on column public.grupos.presentacion is
  'Un solo dato por tema: un enlace https o la ruta del archivo en el almacén presentaciones. Lo publica el capitán.';

create or replace function public.grupo_misma_clase()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.estudiantes as estudiante
    join public.grupos as grupo on grupo.id = new.grupo_id
    where estudiante.cedula = new.cedula
      and estudiante.clase_id = grupo.clase_id
  ) then
    raise exception 'El estudiante no pertenece a la clase de este grupo';
  end if;
  return new;
end;
$$;

drop trigger if exists grupo_miembros_misma_clase on public.grupo_miembros;
create trigger grupo_miembros_misma_clase
  before insert or update of grupo_id, cedula
  on public.grupo_miembros
  for each row
  execute function public.grupo_misma_clase();

create or replace function public.grupo_respeta_cupo()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  cupo integer;
  ocupados integer;
begin
  select limite into cupo from public.grupos where id = new.grupo_id;
  select count(*) into ocupados
  from public.grupo_miembros
  where grupo_id = new.grupo_id
    and cedula <> new.cedula;
  if ocupados >= cupo then
    raise exception 'El grupo ya completó su cupo';
  end if;
  return new;
end;
$$;

drop trigger if exists grupo_miembros_cupo on public.grupo_miembros;
create trigger grupo_miembros_cupo
  before insert or update of grupo_id
  on public.grupo_miembros
  for each row
  execute function public.grupo_respeta_cupo();

alter table public.admins enable row level security;
alter table public.clases enable row level security;
alter table public.estudiantes enable row level security;
alter table public.grupos enable row level security;
alter table public.grupo_miembros enable row level security;

drop policy if exists "admin gestiona admins" on public.admins;
create policy "admin gestiona admins"
  on public.admins
  for all
  to authenticated
  using (public.es_admin() or user_id = auth.uid())
  with check (public.es_admin());

drop policy if exists "admin gestiona clases" on public.clases;
create policy "admin gestiona clases"
  on public.clases
  for all
  to authenticated
  using (public.es_admin())
  with check (public.es_admin());

drop policy if exists "admin gestiona estudiantes" on public.estudiantes;
create policy "admin gestiona estudiantes"
  on public.estudiantes
  for all
  to authenticated
  using (public.es_admin())
  with check (public.es_admin());

drop policy if exists "admin gestiona grupos" on public.grupos;
create policy "admin gestiona grupos"
  on public.grupos
  for all
  to authenticated
  using (public.es_admin())
  with check (public.es_admin());

drop policy if exists "admin gestiona miembros" on public.grupo_miembros;
create policy "admin gestiona miembros"
  on public.grupo_miembros
  for all
  to authenticated
  using (public.es_admin())
  with check (public.es_admin());

create or replace function public.cedula_actual()
returns text
language sql
stable
set search_path = public
as $$
  select nullif(auth.jwt() ->> 'cedula', '');
$$;

create or replace function public.es_capitan(grupo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.grupo_miembros
    where grupo_id = grupo
      and rol = 'capitan'
      and cedula = public.cedula_actual()
  );
$$;

create or replace function public.es_del_grupo(grupo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.grupo_miembros
    where grupo_id = grupo
      and cedula = public.cedula_actual()
  );
$$;

create or replace function public.solo_capitan_cambia_presentacion()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.presentacion is not distinct from old.presentacion then
    return new;
  end if;
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or public.es_admin()
     or public.es_capitan(new.id) then
    return new;
  end if;
  raise exception 'Solo el capitán puede publicar la presentación de este tema';
end;
$$;

drop trigger if exists grupos_presentacion_capitan on public.grupos;
create trigger grupos_presentacion_capitan
  before insert or update of presentacion
  on public.grupos
  for each row
  execute function public.solo_capitan_cambia_presentacion();

create or replace function public.publicar_presentacion(grupo uuid, valor text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  limpio text := nullif(btrim(valor), '');
begin
  if not (public.es_admin() or public.es_capitan(grupo)) then
    raise exception 'Solo el capitán puede publicar la presentación de este tema';
  end if;

  if limpio is not null and not (
    char_length(limpio) <= 500
    and (
      limpio ~ '^https://[^[:space:]]+$'
      or limpio ~* ('^' || grupo::text || '/[^/[:space:]]+\.(pdf|ppt|pptx|doc|docx)$')
    )
  ) then
    raise exception 'La presentación debe ser un enlace https o un archivo de ese tema';
  end if;

  update public.grupos
  set presentacion = limpio
  where id = grupo;

  if not found then
    raise exception 'Ese tema no existe';
  end if;

  delete from storage.objects
  where bucket_id = 'presentaciones'
    and split_part(name, '/', 1) = grupo::text
    and (limpio is null or name is distinct from limpio);
end;
$$;

revoke all on function public.publicar_presentacion(uuid, text) from public;
grant execute on function public.publicar_presentacion(uuid, text) to authenticated;

create or replace function public.grupo_de_ruta(ruta text)
returns uuid
language plpgsql
immutable
set search_path = public
as $$
declare
  carpeta text := split_part(coalesce(ruta, ''), '/', 1);
begin
  if carpeta ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return carpeta::uuid;
  end if;
  return null;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'presentaciones',
  'presentaciones',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admin lee presentaciones" on storage.objects;
create policy "admin lee presentaciones"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'presentaciones' and public.es_admin());

drop policy if exists "admin sube presentaciones" on storage.objects;
create policy "admin sube presentaciones"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'presentaciones' and public.es_admin());

drop policy if exists "admin reemplaza presentaciones" on storage.objects;
create policy "admin reemplaza presentaciones"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'presentaciones' and public.es_admin())
  with check (bucket_id = 'presentaciones' and public.es_admin());

drop policy if exists "admin borra presentaciones" on storage.objects;
create policy "admin borra presentaciones"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'presentaciones' and public.es_admin());

drop policy if exists "grupo lee su presentacion" on storage.objects;
create policy "grupo lee su presentacion"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'presentaciones'
    and public.es_del_grupo(public.grupo_de_ruta(name))
  );

drop policy if exists "capitan sube presentacion" on storage.objects;
create policy "capitan sube presentacion"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'presentaciones'
    and public.es_capitan(public.grupo_de_ruta(name))
  );

drop policy if exists "capitan reemplaza presentacion" on storage.objects;
create policy "capitan reemplaza presentacion"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'presentaciones'
    and public.es_capitan(public.grupo_de_ruta(name))
  )
  with check (
    bucket_id = 'presentaciones'
    and public.es_capitan(public.grupo_de_ruta(name))
  );

drop policy if exists "capitan borra presentacion" on storage.objects;
create policy "capitan borra presentacion"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'presentaciones'
    and public.es_capitan(public.grupo_de_ruta(name))
  );

insert into public.clases (id, etiqueta, cupo_defecto) values
  ('calixto-lunes', 'Lunes · Calixto', 6),
  ('martes-nuevo-bosque', 'Martes · Nuevo Bosque', 5)
on conflict (id) do update
  set etiqueta = excluded.etiqueta,
      cupo_defecto = excluded.cupo_defecto;

-- Cuando el usuario de Authentication ya exista, descomenta y cambia el correo:
-- insert into public.admins (user_id, nombre)
-- select id, 'Docente'
-- from auth.users
-- where email = 'tu-correo@ejemplo.com'
-- on conflict (user_id) do nothing;
