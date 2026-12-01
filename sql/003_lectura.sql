-- Permite que la página publicada lea las clases y los estudiantes,
-- y compruebe si una cédula es de administrador.
-- Pégalo en el SQL Editor y ejecútalo una vez.

grant select on public.clases to anon, authenticated;
grant select on public.estudiantes to anon, authenticated;

drop policy if exists "lectura de clases" on public.clases;
create policy "lectura de clases"
  on public.clases
  for select
  to anon, authenticated
  using (true);

drop policy if exists "lectura de estudiantes" on public.estudiantes;
create policy "lectura de estudiantes"
  on public.estudiantes
  for select
  to anon, authenticated
  using (true);

create or replace function public.soy_admin(p_cedula text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins
    where cedula = regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g')
  );
$$;

revoke all on function public.soy_admin(text) from public;
grant execute on function public.soy_admin(text) to anon, authenticated;
