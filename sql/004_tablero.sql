-- Tablero compartido.
-- Pégalo en el SQL Editor de Supabase y ejecútalo una vez.
-- La página entra con cédula, sin usuario de Auth, así que estas funciones
-- hacen el trabajo y revisan quién llama.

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

create or replace function public.mover_persona(
  p_actor text,
  p_alumno text,
  p_grupo uuid,
  p_rol text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  actor text := regexp_replace(coalesce(p_actor, ''), '\D', '', 'g');
  alumno text := regexp_replace(coalesce(p_alumno, ''), '\D', '', 'g');
  admin boolean := public.soy_admin(actor);
  rol text := case when p_rol = 'capitan' then 'capitan' else 'integrante' end;
  origen uuid;
  destino_cerrado boolean;
  cupo integer;
  ocupados integer;
begin
  if not admin and actor <> alumno then
    raise exception 'Solo puedes anotarte tú';
  end if;

  if not exists (select 1 from public.estudiantes where cedula = alumno) then
    raise exception 'Esa cédula no está en las listas';
  end if;

  select miembros.grupo_id into origen
  from public.grupo_miembros as miembros
  where miembros.cedula = alumno;

  if p_grupo is not null then
    select grupos.cerrado, grupos.limite
    into destino_cerrado, cupo
    from public.grupos
    where grupos.id = p_grupo
    for update;

    if not found then
      raise exception 'Ese grupo ya no existe';
    end if;

    if not exists (
      select 1
      from public.estudiantes
      join public.grupos on grupos.clase_id = estudiantes.clase_id
      where estudiantes.cedula = alumno
        and grupos.id = p_grupo
    ) then
      raise exception 'Ese grupo no es de tu clase';
    end if;
  end if;

  if not admin then
    if rol = 'capitan' then
      raise exception 'El capitán lo elige el administrador';
    end if;
    if origen is not null and exists (
      select 1 from public.grupos where id = origen and cerrado
    ) then
      raise exception 'Tu grupo está cerrado';
    end if;
    if destino_cerrado then
      raise exception 'Ese grupo está cerrado';
    end if;
  end if;

  if p_grupo is not null then
    select count(*) into ocupados
    from public.grupo_miembros
    where grupo_id = p_grupo
      and cedula <> alumno;
    if ocupados >= cupo then
      raise exception 'Ese grupo ya está lleno';
    end if;
  end if;

  delete from public.grupo_miembros where cedula = alumno;

  if p_grupo is null then
    return;
  end if;

  if rol = 'capitan' then
    update public.grupo_miembros
    set rol = 'integrante'
    where grupo_id = p_grupo
      and rol = 'capitan';
  end if;

  insert into public.grupo_miembros (grupo_id, cedula, rol, orden)
  values (
    p_grupo,
    alumno,
    rol,
    (select coalesce(max(miembros.orden), 0) + 1
     from public.grupo_miembros as miembros
     where miembros.grupo_id = p_grupo)
  );
end;
$$;

create or replace function public.crear_grupo(
  p_cedula text,
  p_clase text,
  p_id uuid,
  p_nombre text,
  p_limite integer,
  p_color text,
  p_token text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  nuevo uuid := coalesce(p_id, gen_random_uuid());
  token text := lower(coalesce(p_token, ''));
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede crear grupos';
  end if;
  if not exists (select 1 from public.clases where id = p_clase) then
    raise exception 'Esa clase no existe';
  end if;
  if char_length(btrim(coalesce(p_nombre, ''))) = 0 then
    raise exception 'El grupo necesita un nombre';
  end if;
  if token !~ '^[a-z0-9-]{4,40}$' then
    token := substr(replace(nuevo::text, '-', ''), 1, 10);
  end if;
  while exists (select 1 from public.grupos where grupos.token = token) loop
    token := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end loop;

  insert into public.grupos (id, clase_id, nombre, limite, color, token, orden)
  values (
    nuevo,
    p_clase,
    btrim(p_nombre),
    least(30, greatest(1, coalesce(p_limite, 6))),
    coalesce(nullif(p_color, ''), '#1e6b52'),
    token,
    (select coalesce(max(grupos.orden), 0) + 1
     from public.grupos
     where grupos.clase_id = p_clase)
  );
  return nuevo;
end;
$$;

create or replace function public.actualizar_grupo(
  p_cedula text,
  p_grupo uuid,
  p_nombre text,
  p_limite integer,
  p_cerrado boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  actor text := regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g');
begin
  if public.soy_admin(actor) then
    update public.grupos
    set nombre = coalesce(nullif(btrim(p_nombre), ''), nombre),
        limite = least(30, greatest(1, coalesce(p_limite, limite))),
        cerrado = coalesce(p_cerrado, cerrado)
    where id = p_grupo;
    if not found then
      raise exception 'Ese grupo ya no existe';
    end if;
    return;
  end if;

  if coalesce(p_cerrado, false) and exists (
    select 1
    from public.grupo_miembros
    where grupo_id = p_grupo
      and cedula = actor
      and rol = 'capitan'
  ) then
    update public.grupos
    set cerrado = true
    where id = p_grupo;
    return;
  end if;

  raise exception 'No puedes modificar este grupo';
end;
$$;

create or replace function public.eliminar_grupo(p_cedula text, p_grupo uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede eliminar grupos';
  end if;
  delete from public.grupos where id = p_grupo;
end;
$$;

create or replace function public.guardar_nota(
  p_cedula text,
  p_grupo uuid,
  p_alumno text,
  p_nota numeric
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
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede poner notas';
  end if;
  if nota is not null and (nota < 0 or nota > 5) then
    raise exception 'La nota va de 0.0 a 5.0';
  end if;

  if alumno = '' then
    update public.grupos
    set nota_grupal = nota
    where id = p_grupo;
    if not found then
      raise exception 'Ese grupo ya no existe';
    end if;
    return;
  end if;

  update public.grupo_miembros
  set nota = nota
  where grupo_id = p_grupo
    and cedula = alumno;
  if not found then
    raise exception 'Ese estudiante no está en el grupo';
  end if;
end;
$$;

create or replace function public.vaciar_clase(p_cedula text, p_clase text)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede vaciar la clase';
  end if;
  delete from public.grupos where clase_id = p_clase;
end;
$$;

create or replace function public.importar_grupos(
  p_cedula text,
  p_clase text,
  p_grupos jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  grupo jsonb;
  alumno text;
  nuevo uuid;
  token text;
  indice integer := 0;
  orden_alumno integer;
  limite_real integer;
  nota numeric;
  par record;
begin
  if not public.soy_admin(p_cedula) then
    raise exception 'Solo el administrador puede publicar los grupos';
  end if;
  if not exists (select 1 from public.clases where id = p_clase) then
    raise exception 'Esa clase no existe';
  end if;
  if exists (select 1 from public.grupos where clase_id = p_clase) then
    return;
  end if;

  for grupo in select value from jsonb_array_elements(coalesce(p_grupos, '[]'::jsonb))
  loop
    indice := indice + 1;
    begin
      nuevo := nullif(grupo ->> 'id', '')::uuid;
    exception
      when invalid_text_representation then
        nuevo := null;
    end;
    nuevo := coalesce(nuevo, gen_random_uuid());

    token := lower(coalesce(grupo ->> 'token', ''));
    if token !~ '^[a-z0-9-]{4,40}$' then
      token := substr(replace(nuevo::text, '-', ''), 1, 10);
    end if;
    while exists (select 1 from public.grupos where grupos.token = token) loop
      token := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    end loop;

    limite_real := least(30, greatest(1, coalesce((grupo ->> 'limite')::integer, 6)));
    begin
      nota := round(replace(grupo ->> 'nota_grupal', ',', '.')::numeric, 1);
      if nota < 0 or nota > 5 then
        nota := null;
      end if;
    exception
      when others then
        nota := null;
    end;

    insert into public.grupos (
      id, clase_id, nombre, limite, color, token, cerrado, nota_grupal, orden
    )
    values (
      nuevo,
      p_clase,
      coalesce(nullif(btrim(grupo ->> 'nombre'), ''), 'Sin nombre'),
      30,
      coalesce(nullif(grupo ->> 'color', ''), '#1e6b52'),
      token,
      coalesce((grupo ->> 'cerrado')::boolean, false),
      nota,
      indice
    );

    orden_alumno := 0;
    if coalesce(grupo ->> 'capitan', '') ~ '^[0-9]{5,12}$'
      and exists (
        select 1 from public.estudiantes
        where cedula = grupo ->> 'capitan'
          and clase_id = p_clase
      )
    then
      insert into public.grupo_miembros (grupo_id, cedula, rol, orden)
      values (nuevo, grupo ->> 'capitan', 'capitan', 0);
    end if;

    for alumno in
      select value
      from jsonb_array_elements_text(coalesce(grupo -> 'alumnos', '[]'::jsonb))
    loop
      if alumno = grupo ->> 'capitan' then
        continue;
      end if;
      if alumno !~ '^[0-9]{5,12}$' then
        continue;
      end if;
      if not exists (
        select 1 from public.estudiantes
        where cedula = alumno
          and clase_id = p_clase
      ) then
        continue;
      end if;
      orden_alumno := orden_alumno + 1;
      insert into public.grupo_miembros (grupo_id, cedula, rol, orden)
      values (nuevo, alumno, 'integrante', orden_alumno);
    end loop;

    if jsonb_typeof(grupo -> 'notas') = 'object' then
      for par in select key, value from jsonb_each_text(grupo -> 'notas')
      loop
        begin
          nota := round(replace(par.value, ',', '.')::numeric, 1);
        exception
          when others then
            nota := null;
        end;
        if nota is null or nota < 0 or nota > 5 then
          continue;
        end if;
        update public.grupo_miembros
        set nota = nota
        where grupo_id = nuevo
          and cedula = par.key;
      end loop;
    end if;

    update public.grupos
    set limite = limite_real
    where id = nuevo;
  end loop;
end;
$$;

revoke all on function public.tablero(text, text) from public;
revoke all on function public.mover_persona(text, text, uuid, text) from public;
revoke all on function public.crear_grupo(text, text, uuid, text, integer, text, text) from public;
revoke all on function public.actualizar_grupo(text, uuid, text, integer, boolean) from public;
revoke all on function public.eliminar_grupo(text, uuid) from public;
revoke all on function public.guardar_nota(text, uuid, text, numeric) from public;
revoke all on function public.vaciar_clase(text, text) from public;
revoke all on function public.importar_grupos(text, text, jsonb) from public;

grant execute on function public.tablero(text, text) to anon, authenticated;
grant execute on function public.mover_persona(text, text, uuid, text) to anon, authenticated;
grant execute on function public.crear_grupo(text, text, uuid, text, integer, text, text) to anon, authenticated;
grant execute on function public.actualizar_grupo(text, uuid, text, integer, boolean) to anon, authenticated;
grant execute on function public.eliminar_grupo(text, uuid) to anon, authenticated;
grant execute on function public.guardar_nota(text, uuid, text, numeric) to anon, authenticated;
grant execute on function public.vaciar_clase(text, text) to anon, authenticated;
grant execute on function public.importar_grupos(text, text, jsonb) to anon, authenticated;
