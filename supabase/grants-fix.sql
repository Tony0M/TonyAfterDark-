-- TonyAfterDark — table grants fix (run once in Supabase SQL Editor)
-- Row Level Security policies already exist; these grants let the API roles
-- reach the tables so the policies can apply. Safe to re-run.

grant usage on schema public to anon, authenticated;

grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

grant insert on public.inquiries to anon, authenticated;
grant select, update, delete on public.inquiries to authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
