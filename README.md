# TonyAfterDark Website

Darkness is a Lifestyle. 👑💀

The official Tony Afterdark dark-art website — premium Dark Luxury digital art studio: crowned skulls, reapers, the Court of characters, Tattoo Vault, The Midnight Gallery coloring studio, The Dark Emporium digital store, Custom Design Studio and Tarot Afterdark.

**Digital files only.** Tony Afterdark does not manufacture, print, package or ship physical products. Customers buy digital artwork/design files (prices in USD) and may print them themselves according to the license purchased.

Live site: https://tony0m.github.io/TonyAfterDark-/

## Structure

- `index.html` — main site (existing cinematic sections preserved, artwork embedded)
- `products.js` — store product data (real Gumroad products; can be replaced by Supabase `products` table)
- `store.js` / `upgrade.css` — shop filters, custom design form, consent + GA4-ready tracking, nav drawer
- `config.js` — public configuration only (GA4 measurement ID, Supabase URL + anon key, contact). **Never put secret keys here.**
- `admin.html` — private admin dashboard (Supabase Auth, admin role required)
- `privacy.html`, `robots.txt`, `sitemap.xml`
- `supabase/` — database schema, GA4 Edge Function, and `README-SETUP.md` with exact setup steps
- `.github/workflows/uptime-check.yml` — scheduled availability check

## Setup status

Analytics and the admin dashboard need Tony's accounts connected before they show real data:
Supabase project, GA4 property, contact email and WhatsApp number. See
[`supabase/README-SETUP.md`](supabase/README-SETUP.md). Until then the site runs
honestly in unconfigured mode: shop links go to Gumroad, and custom design
requests produce a copyable brief to send via Facebook — nothing is faked.

@tonyafterdark0
