-- La reserva ya no usa ON CONFLICT.
-- Guardar la ruta ya no borra filas de storage.objects: Supabase lo responde 401.
-- Pégalo completo en el SQL Editor y ejecútalo una vez.
-- No toca el tablero ni las notas.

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

grant execute on function public.reservar_subida(text, uuid, text, text) to anon, authenticated;
grant execute on function public.reservar_lectura(text, uuid, text) to anon, authenticated;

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
  archivo_valido boolean;
begin
  if not public.puede_publicar_presentacion(p_cedula, p_grupo) then
    raise exception 'Solo el capitán puede publicar las entregas de este tema';
  end if;

  if tipo = 'diapositiva' then
    archivo_valido := limpio ~* ('^diapositivas/' || p_grupo::text || '/[^/[:space:]]+\.(ppt|pptx)$');
  elsif tipo = 'cuadernillo' then
    archivo_valido := limpio ~* ('^cuadernillos/' || p_grupo::text || '/[^/[:space:]]+\.(pdf|doc|docx)$');
  elsif tipo = 'html' then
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
end;
$$;

grant execute on function public.publicar_presentacion_cedula(text, uuid, text, text) to anon, authenticated;
