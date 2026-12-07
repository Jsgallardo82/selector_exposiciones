-- Tres entregas por tema: diapositiva, cuadernillo y HTML.
-- Van en el mismo almacén presentaciones, en carpetas distintas.
-- Pégalo en el SQL Editor y ejecútalo una vez.
-- También deja lista la subida si todavía no se ejecutó sql/007_presentacion.sql.

create table if not exists public.presentacion_permisos (
  ruta text primary key,
  accion text not null check (accion in ('subir', 'leer')),
  expira timestamptz not null
);

alter table public.presentacion_permisos enable row level security;

-- Si la tabla ya existía sin clave única en ruta, ON CONFLICT (ruta) responde 400.
delete from public.presentacion_permisos as viejo
where exists (
  select 1
  from public.presentacion_permisos as otro
  where otro.ruta = viejo.ruta
    and otro.ctid > viejo.ctid
);

do $$
begin
  if not exists (
    select 1
    from pg_index as indice
    join pg_class as tabla on tabla.oid = indice.indrelid
    join pg_namespace as esquema on esquema.oid = tabla.relnamespace
    where esquema.nspname = 'public'
      and tabla.relname = 'presentacion_permisos'
      and indice.indisunique
      and indice.indpred is null
      and indice.indexprs is null
      and not coalesce((
        select restriccion.condeferrable
        from pg_constraint as restriccion
        where restriccion.conindid = indice.indexrelid
      ), false)
      and (
        select array_agg(atributo.attname order by clave.orden)
        from unnest(indice.indkey) with ordinality as clave(attnum, orden)
        join pg_attribute as atributo
          on atributo.attrelid = tabla.oid
         and atributo.attnum = clave.attnum
      ) = array['ruta']::name[]
  ) then
    create unique index presentacion_permisos_ruta_key
      on public.presentacion_permisos (ruta);
  end if;
end $$;

create or replace function public.presentacion_permitida(p_ruta text, p_accion text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.presentacion_permisos
    where ruta = p_ruta
      and accion = p_accion
      and expira > now()
  );
$$;

create or replace function public.puede_publicar_presentacion(p_cedula text, p_grupo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.soy_admin(p_cedula)
    or exists (
      select 1
      from public.grupo_miembros
      where grupo_id = p_grupo
        and rol = 'capitan'
        and cedula = regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g')
    );
$$;

create or replace function public.puede_ver_presentacion(p_cedula text, p_grupo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.soy_admin(p_cedula)
    or exists (
      select 1
      from public.estudiantes
      join public.grupos on grupos.clase_id = estudiantes.clase_id
      where estudiantes.cedula = regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g')
        and grupos.id = p_grupo
    );
$$;

revoke all on function public.presentacion_permitida(text, text) from public;
grant execute on function public.presentacion_permitida(text, text) to anon, authenticated;

drop policy if exists "subida reservada" on storage.objects;
create policy "subida reservada"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'presentaciones'
    and public.presentacion_permitida(name, 'subir')
  );

drop policy if exists "reemplazo reservado" on storage.objects;
create policy "reemplazo reservado"
  on storage.objects
  for update
  to anon, authenticated
  using (
    bucket_id = 'presentaciones'
    and public.presentacion_permitida(name, 'subir')
  )
  with check (
    bucket_id = 'presentaciones'
    and public.presentacion_permitida(name, 'subir')
  );

drop policy if exists "lectura reservada" on storage.objects;
create policy "lectura reservada"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'presentaciones'
    and public.presentacion_permitida(name, 'leer')
  );

alter table public.grupos add column if not exists diapositiva text;
alter table public.grupos add column if not exists cuadernillo text;
alter table public.grupos add column if not exists html text;

alter table public.grupos drop constraint if exists grupos_diapositiva_formato;
alter table public.grupos add constraint grupos_diapositiva_formato check (
  diapositiva is null
  or (
    char_length(diapositiva) <= 500
    and (
      diapositiva ~ '^https://[^[:space:]]+$'
      or diapositiva ~* ('^diapositivas/' || id::text || '/[^/[:space:]]+\.(ppt|pptx)$')
    )
  )
);

alter table public.grupos drop constraint if exists grupos_cuadernillo_formato;
alter table public.grupos add constraint grupos_cuadernillo_formato check (
  cuadernillo is null
  or (
    char_length(cuadernillo) <= 500
    and (
      cuadernillo ~ '^https://[^[:space:]]+$'
      or cuadernillo ~* ('^cuadernillos/' || id::text || '/[^/[:space:]]+\.(pdf|doc|docx)$')
    )
  )
);

alter table public.grupos drop constraint if exists grupos_html_formato;
alter table public.grupos add constraint grupos_html_formato check (
  html is null
  or (
    char_length(html) <= 500
    and (
      html ~ '^https://[^[:space:]]+$'
      or html ~* ('^html/' || id::text || '/[^/[:space:]]+\.html?$')
    )
  )
);

comment on column public.grupos.diapositiva is
  'PowerPoint del tema, o un enlace https. Lo publica el capitán.';
comment on column public.grupos.cuadernillo is
  'Cuadernillo en Word o PDF, o un enlace https. Lo publica el capitán.';
comment on column public.grupos.html is
  'Página HTML del tema, o un enlace https. Lo publica el capitán.';

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/html'
]
where id = 'presentaciones';

create or replace function public.solo_capitan_cambia_entregas()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.diapositiva is not distinct from old.diapositiva
     and new.cuadernillo is not distinct from old.cuadernillo
     and new.html is not distinct from old.html then
    return new;
  end if;
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or public.es_admin()
     or public.es_capitan(new.id) then
    return new;
  end if;
  raise exception 'Solo el capitán puede publicar las entregas de este tema';
end;
$$;

drop trigger if exists grupos_entregas_capitan on public.grupos;
create trigger grupos_entregas_capitan
  before update of diapositiva, cuadernillo, html
  on public.grupos
  for each row
  execute function public.solo_capitan_cambia_entregas();

drop function if exists public.reservar_subida(text, uuid, text);
drop function if exists public.reservar_lectura(text, uuid);
drop function if exists public.publicar_presentacion_cedula(text, uuid, text);

create or replace function public.reservar_subida(
  p_cedula text,
  p_grupo uuid,
  p_tipo text,
  p_nombre text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  tipo text := lower(btrim(coalesce(p_tipo, '')));
  extension text := lower(substring(coalesce(p_nombre, '') from '\.([a-zA-Z0-9]+)$'));
  base text := btrim(regexp_replace(
    lower(regexp_replace(coalesce(p_nombre, ''), '\.[^.]*$', '')),
    '[^a-z0-9]+', '-', 'g'
  ), '-');
  carpeta text;
  ruta text;
begin
  if not public.puede_publicar_presentacion(p_cedula, p_grupo) then
    raise exception 'Solo el capitán puede publicar las entregas de este tema';
  end if;
  if not exists (select 1 from public.grupos where id = p_grupo) then
    raise exception 'Ese tema no existe';
  end if;

  if tipo = 'diapositiva' and extension in ('ppt', 'pptx') then
    carpeta := 'diapositivas';
  elsif tipo = 'cuadernillo' and extension in ('pdf', 'doc', 'docx') then
    carpeta := 'cuadernillos';
  elsif tipo = 'html' and extension in ('html', 'htm') then
    carpeta := 'html';
  elsif tipo = 'diapositiva' then
    raise exception 'La diapositiva debe ser PowerPoint (.ppt o .pptx)';
  elsif tipo = 'cuadernillo' then
    raise exception 'El cuadernillo debe ser Word o PDF';
  elsif tipo = 'html' then
    raise exception 'La página debe ser un archivo HTML';
  else
    raise exception 'Esa entrega no existe';
  end if;

  if base = '' then
    base := tipo;
  end if;
  ruta := carpeta || '/' || p_grupo::text || '/' || left(base, 60) || '.' || extension;

  delete from public.presentacion_permisos where expira < now();
  delete from public.presentacion_permisos as permiso
  where permiso.ruta = ruta;
  delete from storage.objects
  where bucket_id = 'presentaciones'
    and name = ruta;
  insert into public.presentacion_permisos (ruta, accion, expira)
  values (ruta, 'subir', now() + interval '10 minutes');
  return ruta;
end;
$$;

create or replace function public.reservar_lectura(
  p_cedula text,
  p_grupo uuid,
  p_tipo text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  tipo text := lower(btrim(coalesce(p_tipo, '')));
  ruta text;
begin
  if not public.puede_ver_presentacion(p_cedula, p_grupo) then
    raise exception 'No puedes abrir las entregas de este tema';
  end if;

  if tipo = 'diapositiva' then
    select diapositiva into ruta from public.grupos where id = p_grupo;
  elsif tipo = 'cuadernillo' then
    select cuadernillo into ruta from public.grupos where id = p_grupo;
  elsif tipo = 'html' then
    select html into ruta from public.grupos where id = p_grupo;
  else
    raise exception 'Esa entrega no existe';
  end if;

  if ruta is null or ruta ~ '^https://' then
    raise exception 'Esta entrega no tiene un archivo';
  end if;

  delete from public.presentacion_permisos where expira < now();
  delete from public.presentacion_permisos as permiso
  where permiso.ruta = ruta;
  insert into public.presentacion_permisos (ruta, accion, expira)
  values (ruta, 'leer', now() + interval '5 minutes');
  return ruta;
end;
$$;

create or replace function public.publicar_presentacion_cedula(
  p_cedula text,
  p_grupo uuid,
  p_tipo text,
  p_valor text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  tipo text := lower(btrim(coalesce(p_tipo, '')));
  limpio text := nullif(btrim(p_valor), '');
  carpeta text;
  archivo_valido boolean;
begin
  if not public.puede_publicar_presentacion(p_cedula, p_grupo) then
    raise exception 'Solo el capitán puede publicar las entregas de este tema';
  end if;

  if tipo = 'diapositiva' then
    carpeta := 'diapositivas';
    archivo_valido := limpio ~* ('^diapositivas/' || p_grupo::text || '/[^/[:space:]]+\.(ppt|pptx)$');
  elsif tipo = 'cuadernillo' then
    carpeta := 'cuadernillos';
    archivo_valido := limpio ~* ('^cuadernillos/' || p_grupo::text || '/[^/[:space:]]+\.(pdf|doc|docx)$');
  elsif tipo = 'html' then
    carpeta := 'html';
    archivo_valido := limpio ~* ('^html/' || p_grupo::text || '/[^/[:space:]]+\.html?$');
  else
    raise exception 'Esa entrega no existe';
  end if;

  if limpio is not null and not (
    char_length(limpio) <= 500
    and (limpio ~ '^https://[^[:space:]]+$' or archivo_valido)
  ) then
    raise exception 'La entrega debe ser un enlace https o un archivo de ese tipo';
  end if;

  if tipo = 'diapositiva' then
    update public.grupos set diapositiva = limpio where id = p_grupo;
  elsif tipo = 'cuadernillo' then
    update public.grupos set cuadernillo = limpio where id = p_grupo;
  else
    update public.grupos set html = limpio where id = p_grupo;
  end if;
  if not found then
    raise exception 'Ese tema no existe';
  end if;

  delete from storage.objects
  where bucket_id = 'presentaciones'
    and name like carpeta || '/' || p_grupo::text || '/%'
    and (limpio is null or name is distinct from limpio);
end;
$$;

create or replace function public.tablero(p_cedula text, p_clase text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  actor text := regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g');
  clase text;
  resultado jsonb;
begin
  if public.soy_admin(actor) then
    clase := p_clase;
  else
    select estudiantes.clase_id into clase
    from public.estudiantes
    where estudiantes.cedula = actor;
  end if;

  if clase is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', grupos.id,
      'token', grupos.token,
      'nombre', grupos.nombre,
      'limite', grupos.limite,
      'color', grupos.color,
      'cerrado', grupos.cerrado,
      'nota_grupal', grupos.nota_grupal,
      'diapositiva', grupos.diapositiva,
      'cuadernillo', grupos.cuadernillo,
      'html', grupos.html,
      'capitan', (
        select miembros.cedula
        from public.grupo_miembros as miembros
        where miembros.grupo_id = grupos.id
          and miembros.rol = 'capitan'
      ),
      'alumnos', coalesce((
        select jsonb_agg(miembros.cedula order by miembros.orden, miembros.cedula)
        from public.grupo_miembros as miembros
        where miembros.grupo_id = grupos.id
          and miembros.rol = 'integrante'
      ), '[]'::jsonb),
      'notas', coalesce((
        select jsonb_object_agg(miembros.cedula, miembros.nota)
        from public.grupo_miembros as miembros
        where miembros.grupo_id = grupos.id
          and miembros.nota is not null
      ), '{}'::jsonb)
    )
    order by grupos.orden, grupos.creado_en
  ), '[]'::jsonb)
  into resultado
  from public.grupos
  where grupos.clase_id = clase;

  return resultado;
end;
$$;

revoke all on function public.reservar_subida(text, uuid, text, text) from public;
revoke all on function public.reservar_lectura(text, uuid, text) from public;
revoke all on function public.publicar_presentacion_cedula(text, uuid, text, text) from public;

grant execute on function public.reservar_subida(text, uuid, text, text) to anon, authenticated;
grant execute on function public.reservar_lectura(text, uuid, text) to anon, authenticated;
grant execute on function public.publicar_presentacion_cedula(text, uuid, text, text) to anon, authenticated;
