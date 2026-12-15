-- Applied to project jpbgfzslmntmtzvfebiw on 2026-12-15.
-- Admin access for the separate Veera TV admin site (admin.veeraplay.in).
-- Firebase ID tokens carry no role claim, so requests run as `anon`; every
-- write is therefore gated by RLS on the verified email in the token.
-- After applying, add admins with:
--   insert into private.admins (email) values ('<admin email in lower case>');

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table private.admins (
  email text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  added_at timestamptz not null default now()
);
revoke all on private.admins from public, anon, authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/veeratv'
    and (auth.jwt() ->> 'aud') = 'veeratv'
    and (auth.jwt() ->> 'email_verified') = 'true'
    and exists (
      select 1 from private.admins a where a.email = lower(auth.jwt() ->> 'email')
    ),
    false
  );
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;

-- Lets the admin site ask "am I an admin?" without exposing the admins table.
create or replace function public.am_i_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select private.is_admin(); $$;
revoke all on function public.am_i_admin() from public;
grant execute on function public.am_i_admin() to anon, authenticated;

drop policy if exists "Signed-in Veera TV users can read published titles" on public.titles;
create policy "Viewers read published titles, admins read all"
  on public.titles for select to anon, authenticated
  using (
    (
      is_published
      and (select auth.jwt() ->> 'iss') = 'https://securetoken.google.com/veeratv'
      and (select auth.jwt() ->> 'aud') = 'veeratv'
    )
    or (select private.is_admin())
  );

create policy "Admins add titles"
  on public.titles for insert to anon, authenticated
  with check ((select private.is_admin()));

create policy "Admins edit titles"
  on public.titles for update to anon, authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admins delete titles"
  on public.titles for delete to anon, authenticated
  using ((select private.is_admin()));

grant insert, update, delete on public.titles to anon, authenticated;

alter table public.titles
  add constraint titles_title_length check (char_length(btrim(title)) between 1 and 200),
  add constraint titles_images_https check (
    (poster_url is null or poster_url ~ '^https://')
    and (banner_url is null or banner_url ~ '^https://')
    and (title_png_url is null or title_png_url ~ '^https://')
  ),
  add constraint titles_description_length check (description is null or char_length(description) <= 2000);
