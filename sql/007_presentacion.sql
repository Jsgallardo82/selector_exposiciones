-- El capitán publica la presentación de su tema con la cédula,
-- sin usuario de Authentication.
-- Pégalo en el SQL Editor y ejecútalo una vez.

create table if not exists public.presentacion_permisos (
  ruta text primary key,
  accion text not null check (accion in ('subir', 'leer')),
  expira timestamptz not null
);

alter table public.presentacion_permisos enable row level security;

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

create or replace function public.reservar_subida(
  p_cedula text,
  p_grupo uuid,
  p_nombre text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  extension text := lower(substring(coalesce(p_nombre, '') from '\.([a-zA-Z0-9]+)$'));
  base text := btrim(regexp_replace(
    lower(regexp_replace(coalesce(p_nombre, ''), '\.[^.]*$', '')),
    '[^a-z0-9]+', '-', 'g'
  ), '-');
  ruta text;
begin
  if not public.puede_publicar_presentacion(p_cedula, p_grupo) then
    raise exception 'Solo el capitán puede publicar la presentación de este tema';
  end if;
  if not exists (select 1 from public.grupos where id = p_grupo) then
    raise exception 'Ese tema no existe';
  end if;
  if extension not in ('pdf', 'ppt', 'pptx', 'doc', 'docx') then
    raise exception 'El archivo debe ser PDF, PowerPoint o Word';
  end if;
  if base = '' then
    base := 'presentacion';
  end if;
  ruta := p_grupo::text || '/' || left(base, 60) || '.' || extension;

  delete from public.presentacion_permisos where expira < now();
  delete from public.presentacion_permisos as permiso
  where permiso.ruta = ruta;
  insert into public.presentacion_permisos (ruta, accion, expira)
  values (ruta, 'subir', now() + interval '10 minutes');
  return ruta;
end;
$$;

create or replace function public.reservar_lectura(p_cedula text, p_grupo uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  ruta text;
begin
  if not public.puede_ver_presentacion(p_cedula, p_grupo) then
    raise exception 'No puedes abrir la presentación de este tema';
  end if;
  select presentacion into ruta
  from public.grupos
  where id = p_grupo;
  if ruta is null or ruta !~* ('^' || p_grupo::text || '/[^/[:space:]]+\.(pdf|ppt|pptx|doc|docx)$') then
    raise exception 'Este tema no tiene un archivo';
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
  p_valor text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  limpio text := nullif(btrim(p_valor), '');
begin
  if not public.puede_publicar_presentacion(p_cedula, p_grupo) then
    raise exception 'Solo el capitán puede publicar la presentación de este tema';
  end if;
  if limpio is not null and not (
    char_length(limpio) <= 500
    and (
      limpio ~ '^https://[^[:space:]]+$'
      or limpio ~* ('^' || p_grupo::text || '/[^/[:space:]]+\.(pdf|ppt|pptx|doc|docx)$')
    )
  ) then
    raise exception 'La presentación debe ser un enlace https o un archivo de ese tema';
  end if;

  update public.grupos
  set presentacion = limpio
  where id = p_grupo;
  if not found then
    raise exception 'Ese tema no existe';
  end if;

  delete from storage.objects
  where bucket_id = 'presentaciones'
    and split_part(name, '/', 1) = p_grupo::text
    and (limpio is null or name is distinct from limpio);

  delete from public.presentacion_permisos
  where ruta = p_grupo::text || '/' || split_part(coalesce(limpio, ''), '/', 2)
    and accion = 'subir';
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
      'presentacion', grupos.presentacion,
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

revoke all on function public.presentacion_permitida(text, text) from public;
revoke all on function public.puede_publicar_presentacion(text, uuid) from public;
revoke all on function public.puede_ver_presentacion(text, uuid) from public;
revoke all on function public.reservar_subida(text, uuid, text) from public;
revoke all on function public.reservar_lectura(text, uuid) from public;
revoke all on function public.publicar_presentacion_cedula(text, uuid, text) from public;

grant execute on function public.presentacion_permitida(text, text) to anon, authenticated;
grant execute on function public.reservar_subida(text, uuid, text) to anon, authenticated;
grant execute on function public.reservar_lectura(text, uuid) to anon, authenticated;
grant execute on function public.publicar_presentacion_cedula(text, uuid, text) to anon, authenticated;
