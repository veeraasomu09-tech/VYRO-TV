-- Applied to project jpbgfzslmntmtzvfebiw on 2026-12-15.
-- Same rule as before (signed-in Veera TV viewers read published titles,
-- admins read every title), with the Firebase check moved into a function so
-- Postgres evaluates it once per query instead of once per row.

create or replace function private.is_viewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/veeratv'
    and (auth.jwt() ->> 'aud') = 'veeratv',
    false
  );
$$;
revoke all on function private.is_viewer() from public;
grant execute on function private.is_viewer() to anon, authenticated;

drop policy if exists "Viewers read published titles, admins read all" on public.titles;
create policy "Viewers read published titles, admins read all"
  on public.titles for select to anon, authenticated
  using ((is_published and (select private.is_viewer())) or (select private.is_admin()));
