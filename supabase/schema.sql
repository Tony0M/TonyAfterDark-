-- =====================================================================
-- TonyAfterDark — Supabase schema (Phase 1)
-- Run this whole file once in: Supabase Dashboard > SQL Editor > Run
-- It is safe to run again: tables use IF NOT EXISTS, policies are
-- dropped and recreated, seeds use ON CONFLICT.
--
-- Security model:
--   * Row Level Security (RLS) is ON for every table.
--   * The public anon key can only: submit a new inquiry, upload a
--     reference image, read published products, read site settings.
--   * Only a logged-in user whose profiles.role = 'admin' can read /
--     change inquiries, manage products, or change settings.
--   * The service_role key bypasses RLS. NEVER put it in the website.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  role       text not null default 'customer'
             check (role in ('admin', 'customer')),
  created_at timestamptz not null default now()
);

create table if not exists public.inquiries (
  id               uuid primary key default gen_random_uuid(),
  reference        text unique not null,
  name             text not null,
  email            text not null,
  category         text,
  idea             text,
  colors_style     text,
  intended_use     text,
  file_format      text,
  dimensions_model text,
  budget_range     text,
  deadline         date,
  notes            text,
  reference_path   text,
  status           text not null default 'new'
                   check (status in ('new', 'pending', 'in_progress', 'completed', 'cancelled')),
  internal_notes   text,
  quoted_price_usd numeric,
  utm              jsonb,
  source_page      text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  slug         text unique not null,
  title        text not null,
  description  text,
  category     text,
  type         text,
  style        text,
  character    text,
  colors       text[] not null default '{}',
  price_usd    numeric,
  format       text,
  resolution   text,
  license      text not null default 'Personal use',
  customizable boolean not null default false,
  image_url    text,
  buy_url      text,
  published    boolean not null default false,
  featured     boolean not null default false,
  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.site_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists inquiries_status_idx    on public.inquiries (status);
create index if not exists inquiries_created_idx   on public.inquiries (created_at desc);
create index if not exists products_published_idx  on public.products (published, sort_order);

-- ---------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists inquiries_set_updated_at on public.inquiries;
create trigger inquiries_set_updated_at
  before update on public.inquiries
  for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
  before update on public.site_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Admin helper
-- security definer so RLS policies can check the caller's role
-- without infinite recursion on the profiles table.
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.inquiries     enable row level security;
alter table public.products      enable row level security;
alter table public.site_settings enable row level security;

-- profiles: a user can read their own row; admins can do everything.
drop policy if exists "profiles_select_own"  on public.profiles;
drop policy if exists "profiles_admin_all"   on public.profiles;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy "profiles_admin_all"
  on public.profiles for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- inquiries: anyone (anon or logged in) may submit a NEW inquiry only.
-- They cannot set internal notes or a quoted price, and they can never
-- read inquiries back. Only admins can read / update / delete.
drop policy if exists "inquiries_public_insert" on public.inquiries;
drop policy if exists "inquiries_admin_select"  on public.inquiries;
drop policy if exists "inquiries_admin_update"  on public.inquiries;
drop policy if exists "inquiries_admin_delete"  on public.inquiries;

create policy "inquiries_public_insert"
  on public.inquiries for insert
  to anon, authenticated
  with check (
    status = 'new'
    and internal_notes is null
    and quoted_price_usd is null
  );

create policy "inquiries_admin_select"
  on public.inquiries for select
  to authenticated
  using (public.is_admin());

create policy "inquiries_admin_update"
  on public.inquiries for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "inquiries_admin_delete"
  on public.inquiries for delete
  to authenticated
  using (public.is_admin());

-- products: public can read published products only; admins manage all.
drop policy if exists "products_public_select" on public.products;
drop policy if exists "products_admin_all"     on public.products;

create policy "products_public_select"
  on public.products for select
  to anon, authenticated
  using (published = true);

create policy "products_admin_all"
  on public.products for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- site_settings: public can read; admins manage.
drop policy if exists "site_settings_public_select" on public.site_settings;
drop policy if exists "site_settings_admin_all"     on public.site_settings;

create policy "site_settings_public_select"
  on public.site_settings for select
  to anon, authenticated
  using (true);

create policy "site_settings_admin_all"
  on public.site_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Storage: private bucket for custom-design reference images
-- Public visitors may upload (insert) into the inquiries/ folder only.
-- They cannot read, list, update, or delete files. Only admins can
-- read them (the admin dashboard uses short-lived signed URLs).
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('inquiry-references', 'inquiry-references', false)
on conflict (id) do update set public = false;

drop policy if exists "inquiry_refs_public_insert" on storage.objects;
drop policy if exists "inquiry_refs_admin_select"  on storage.objects;
drop policy if exists "inquiry_refs_admin_delete"  on storage.objects;

create policy "inquiry_refs_public_insert"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'inquiry-references'
    and (storage.foldername(name))[1] = 'inquiries'
  );

create policy "inquiry_refs_admin_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'inquiry-references'
    and public.is_admin()
  );

create policy "inquiry_refs_admin_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'inquiry-references'
    and public.is_admin()
  );

-- ---------------------------------------------------------------------
-- Seed: site settings (edit later from the admin dashboard)
-- ---------------------------------------------------------------------

insert into public.site_settings (key, value) values
  ('announcement', '{"text": "", "enabled": false}'::jsonb),
  ('contact',      '{"email": "", "whatsapp": ""}'::jsonb),
  ('socials',      '{"facebook": "https://www.facebook.com/share/1EPLkCbZsT/", "gumroad": "https://antoinehema.gumroad.com", "kofi": "https://ko-fi.com/tonyafterdark", "pinterest": "https://www.pinterest.com/TonyAfterDark0/", "instagram": "https://www.instagram.com/tonyafterdark0", "youtube": "https://www.youtube.com/@TonyAfterDarkOfficial", "tiktok": "https://www.tiktok.com/@tonyafterdark0"}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Seed: the 10 real Gumroad products, UNPUBLISHED (published = false)
-- so Tony can review and publish each one from the admin dashboard.
-- Prices are USD. Buy URLs point to the real Gumroad product pages.
-- Digital files only — no physical shipping.
-- ---------------------------------------------------------------------

insert into public.products
  (slug, title, description, category, type, price_usd, format, license, buy_url, published, featured, sort_order)
values
  ('the-midnight-gallery-coloring-book',
   'The Midnight Gallery — Professional Edition Coloring Book',
   'Professional dark-art coloring book: intricate story pages from the TonyAfterDark world, each with its meaning and a luxury color guide. Digital PDF download.',
   'Coloring Books', 'Digital download', 9.99, 'PDF',
   'Personal use', 'https://antoinehema.gumroad.com/l/wowmpf', false, true, 1),
  ('wallpaper-vault-vol-1-the-crowned-darkness',
   'The Wallpaper Vault Vol. 1 — The Crowned Darkness',
   'Luxury dark wallpapers for phone and desktop, including exclusive pieces. Digital download.',
   'Wallpapers', 'Digital download', 7.99, 'JPG (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/bmyvti', false, true, 2),
  ('sticker-pack-no-001',
   'TonyAfterDark Sticker Pack No. 001',
   'Premium 3D dark-art sticker pack. Transparent PNGs plus a printable sheet. Digital download.',
   'Stickers', 'Digital download', 6.99, 'PNG (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/usiidw', false, false, 3),
  ('sticker-pack-no-002-blood-moon-requiem',
   'TonyAfterDark Sticker Pack No. 002 — Blood Moon Requiem',
   'Premium 3D dark-art sticker pack. Transparent PNGs plus a printable sheet. Digital download.',
   'Stickers', 'Digital download', 6.99, 'PNG (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/boumhc', false, false, 4),
  ('calendar-2027-twelve-realms',
   'TonyAfterDark Calendar 2027 — Twelve Realms',
   'Printable 2027 calendar: twelve realms, twelve characters, an original dark quote and ritual for every month. Digital PDF download.',
   'Calendars', 'Digital download', 9.99, 'PDF',
   'Personal use', 'https://antoinehema.gumroad.com/l/jwzrtf', false, true, 5),
  ('tattoo-vault-pack',
   'Tattoo Vault — The Forbidden Collection Pack',
   'Gothic tattoo designs, each in a dark poster version and a clean tattoo version. Digital download.',
   'Tattoo Designs', 'Digital download', 9.99, 'JPG/PNG (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/vclcn', false, false, 6),
  ('tarot-afterdark-printable-deck',
   'Tarot Afterdark — Printable Deck + Meanings Guide',
   'Printable tarot deck from the TonyAfterDark characters and world, with a meanings guide. Digital download.',
   'Tarot', 'Digital download', 12.99, 'PDF (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/qaxupd', false, true, 7),
  ('dark-decor-posters',
   'Dark Decor — 10 Luxury Posters',
   'Ten luxury dark-art posters for your walls. Print-ready digital files.',
   'Posters', 'Digital download', 7.99, 'JPG/PDF (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/vfsfab', false, false, 8),
  ('the-shadow-journal',
   'The Shadow Journal',
   'A dark guided journal from the TonyAfterDark world. Digital PDF download.',
   'Journals', 'Digital download', 9.99, 'PDF',
   'Personal use', 'https://antoinehema.gumroad.com/l/zemgsy', false, false, 9),
  ('tonyafterdark-playing-cards',
   'TonyAfterDark Playing Cards',
   '54-card printable deck: the characters as kings and queens, suits of skulls, roses, swords and moons. Digital download.',
   'Playing Cards', 'Digital download', 12.99, 'PDF/PNG (ZIP)',
   'Personal use', 'https://antoinehema.gumroad.com/l/uaglet', false, false, 10)
on conflict (slug) do nothing;

-- =====================================================================
-- AFTER running this file:
--   1. Create Tony's login: Authentication > Users > Add user
--   2. Make him admin (replace the email, then run in SQL Editor):
--
--      insert into public.profiles (id, email, role)
--      select id, email, 'admin' from auth.users
--      where email = 'TONY-EMAIL-HERE'
--      on conflict (id) do update set role = 'admin';
--
-- Full steps: supabase/README-SETUP.md
-- =====================================================================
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
