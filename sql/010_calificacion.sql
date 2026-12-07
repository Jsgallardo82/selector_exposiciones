-- Hoja de calificación por grupo.
-- Pégalo en el SQL Editor y ejecútalo una vez.
-- Se puede volver a correr.
-- Diapositivas, cuadernillo y exposición grupal son del grupo.
-- La exposición individual sale de una rúbrica por estudiante.
-- El simulador solo entra en el promedio de los salones que lo entregan.
-- Si vuelves a correr sql/008_entregas.sql, corre este archivo después.

alter table public.clases
  add column if not exists evalua_simulador boolean not null default false;

alter table public.grupos
  add column if not exists nota_diapositivas numeric(3, 1),
  add column if not exists nota_cuadernillo numeric(3, 1),
  add column if not exists nota_simulador numeric(3, 1);

alter table public.grupos drop constraint if exists grupos_nota_diapositivas_rango;
alter table public.grupos add constraint grupos_nota_diapositivas_rango
  check (nota_diapositivas is null or nota_diapositivas between 0 and 5);

alter table public.grupos drop constraint if exists grupos_nota_cuadernillo_rango;
alter table public.grupos add constraint grupos_nota_cuadernillo_rango
  check (nota_cuadernillo is null or nota_cuadernillo between 0 and 5);

alter table public.grupos drop constraint if exists grupos_nota_simulador_rango;
alter table public.grupos add constraint grupos_nota_simulador_rango
  check (nota_simulador is null or nota_simulador between 0 and 5);

alter table public.grupo_miembros
  add column if not exists rubrica jsonb;

alter table public.grupos
  add column if not exists rubrica_diapositivas jsonb,
  add column if not exists rubrica_cuadernillo jsonb,
  add column if not exists rubrica_grupal jsonb,
  add column if not exists rubrica_simulador jsonb;

create or replace function public.definir_simulador(
  p_cedula text,
  p_clase text,
  p_evalua boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede cambiar la evaluación';
  end if;
  update public.clases
  set evalua_simulador = coalesce(p_evalua, false)
  where id = p_clase;
  if not found then
    raise exception 'Esa clase no existe';
  end if;
end;
$$;

drop function if exists public.guardar_nota(text, uuid, text, numeric);
drop function if exists public.guardar_nota(text, uuid, text, numeric, text);

create function public.guardar_nota(
  p_cedula text,
  p_grupo uuid,
  p_alumno text,
  p_nota numeric,
  p_criterio text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  alumno text := regexp_replace(coalesce(p_alumno, ''), '\D', '', 'g');
  nota numeric := case when p_nota is null then null else round(p_nota, 1) end;
  criterio text := lower(btrim(coalesce(p_criterio, '')));
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede poner notas';
  end if;
  if nota is not null and (nota < 0 or nota > 5) then
    raise exception 'La nota va de 0.0 a 5.0';
  end if;
  if criterio = '' then
    criterio := case when alumno = '' then 'grupal' else 'individual' end;
  end if;

  if criterio = 'diapositivas' then
    update public.grupos set nota_diapositivas = nota where id = p_grupo;
  elsif criterio = 'cuadernillo' then
    update public.grupos set nota_cuadernillo = nota where id = p_grupo;
  elsif criterio = 'grupal' then
    update public.grupos set nota_grupal = nota where id = p_grupo;
  elsif criterio = 'simulador' then
    update public.grupos set nota_simulador = nota where id = p_grupo;
  elsif criterio = 'individual' then
    if alumno = '' then
      raise exception 'La exposición individual es de un estudiante';
    end if;
    update public.grupo_miembros
    set nota = nota
    where grupo_id = p_grupo
      and cedula = alumno;
  else
    raise exception 'Ese criterio no existe';
  end if;

  if not found then
    raise exception 'Ese grupo o estudiante ya no está';
  end if;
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
      'nota_diapositivas', grupos.nota_diapositivas,
      'nota_cuadernillo', grupos.nota_cuadernillo,
      'nota_simulador', grupos.nota_simulador,
      'rubrica_diapositivas', grupos.rubrica_diapositivas,
      'rubrica_cuadernillo', grupos.rubrica_cuadernillo,
      'rubrica_grupal', grupos.rubrica_grupal,
      'rubrica_simulador', grupos.rubrica_simulador,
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
      ), '{}'::jsonb),
      'rubricas', coalesce((
        select jsonb_object_agg(miembros.cedula, miembros.rubrica)
        from public.grupo_miembros as miembros
        where miembros.grupo_id = grupos.id
          and miembros.rubrica is not null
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

drop function if exists public.guardar_rubrica(text, uuid, text, jsonb);

create function public.guardar_rubrica(
  p_cedula text,
  p_grupo uuid,
  p_alumno text,
  p_rubrica jsonb,
  p_criterio text default 'individual'
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  alumno text := regexp_replace(coalesce(p_alumno, ''), '\D', '', 'g');
  criterio text := lower(btrim(coalesce(p_criterio, 'individual')));
  datos jsonb := coalesce(p_rubrica, '{}'::jsonb);
  limpia jsonb := '{}'::jsonb;
  claves text[];
  clave text;
  crudo text;
  valor numeric;
  suma numeric := 0;
  puestos integer := 0;
  promedio numeric;
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede poner notas';
  end if;
  if criterio = '' then
    criterio := 'individual';
  end if;
  if criterio = 'individual' and alumno = '' then
    raise exception 'La exposición individual es de un estudiante';
  end if;
  if jsonb_typeof(datos) is distinct from 'object' then
    raise exception 'La rúbrica no tiene el formato esperado';
  end if;

  if criterio = 'individual' then
    claves := array['oral', 'tecnico', 'lectura', 'dominio', 'organizacion'];
  elsif criterio = 'diapositivas' then
    claves := array['contenido', 'lectura_visual', 'orden', 'figuras', 'cuidado'];
  elsif criterio = 'cuadernillo' then
    claves := array['desarrollo', 'rigor', 'ejemplos', 'figuras_texto', 'presentacion'];
  elsif criterio = 'grupal' then
    claves := array['reparto', 'cobertura', 'enlaces', 'material', 'cierre'];
  elsif criterio = 'simulador' then
    claves := array['modelo', 'interaccion', 'claridad', 'acuerdo', 'funcionamiento'];
  else
    raise exception 'Ese criterio no existe';
  end if;

  foreach clave in array claves
  loop
    crudo := nullif(btrim(datos ->> clave), '');
    if crudo is null then
      continue;
    end if;
    begin
      valor := round(replace(crudo, ',', '.')::numeric, 1);
    exception
      when others then
        raise exception 'La nota va de 0.0 a 5.0';
    end;
    if valor < 0 or valor > 5 then
      raise exception 'La nota va de 0.0 a 5.0';
    end if;
    limpia := limpia || jsonb_build_object(clave, valor);
    suma := suma + valor;
    puestos := puestos + 1;
  end loop;

  promedio := case when puestos = 0 then null else round(suma / puestos, 1) end;

  if criterio = 'individual' then
    update public.grupo_miembros
    set rubrica = case when limpia = '{}'::jsonb then null else limpia end,
        nota = promedio
    where grupo_id = p_grupo
      and cedula = alumno;
  elsif criterio = 'diapositivas' then
    update public.grupos
    set rubrica_diapositivas = case when limpia = '{}'::jsonb then null else limpia end,
        nota_diapositivas = promedio
    where id = p_grupo;
  elsif criterio = 'cuadernillo' then
    update public.grupos
    set rubrica_cuadernillo = case when limpia = '{}'::jsonb then null else limpia end,
        nota_cuadernillo = promedio
    where id = p_grupo;
  elsif criterio = 'grupal' then
    update public.grupos
    set rubrica_grupal = case when limpia = '{}'::jsonb then null else limpia end,
        nota_grupal = promedio
    where id = p_grupo;
  else
    update public.grupos
    set rubrica_simulador = case when limpia = '{}'::jsonb then null else limpia end,
        nota_simulador = promedio
    where id = p_grupo;
  end if;

  if not found then
    raise exception 'Ese grupo o estudiante ya no está';
  end if;
  return promedio;
end;
$$;

revoke all on function public.definir_simulador(text, text, boolean) from public;
revoke all on function public.guardar_rubrica(text, uuid, text, jsonb, text) from public;
revoke all on function public.guardar_nota(text, uuid, text, numeric, text) from public;

grant execute on function public.definir_simulador(text, text, boolean) to anon, authenticated;
grant execute on function public.guardar_nota(text, uuid, text, numeric, text) to anon, authenticated;
grant execute on function public.guardar_rubrica(text, uuid, text, jsonb, text) to anon, authenticated;
