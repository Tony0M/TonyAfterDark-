/*
 * TonyAfterDark — public site configuration
 * -----------------------------------------
 * This file is loaded by the public website AND by admin.html.
 * It is visible to every visitor, so ONLY public values belong here.
 *
 * SAFE to put here:
 *   - GA4_MEASUREMENT_ID  (e.g. "G-XXXXXXXXXX" — public by design)
 *   - SUPABASE_URL        (your project URL — public by design)
 *   - SUPABASE_ANON_KEY   (the "anon" / publishable key — public-safe
 *                          ONLY because Row Level Security (RLS) in
 *                          supabase/schema.sql controls what it can do)
 *   - CONTACT_EMAIL / WHATSAPP_NUMBER (only if Tony wants them public)
 *
 * NEVER put here:
 *   - Supabase service_role key (it bypasses all security)
 *   - GA service-account private key or any Google secret
 *   - Any password, token, or private API key
 * Those belong only in Supabase Edge Function secrets (see
 * supabase/README-SETUP.md).
 *
 * Empty string "" means "not connected yet". The site and the admin
 * dashboard show an honest "not connected" state for empty values —
 * they never invent data.
 */
window.TONY_CONFIG = {
  // Google Analytics 4 measurement ID, e.g. "G-XXXXXXXXXX". Leave "" until created.
  GA4_MEASUREMENT_ID: "G-BWGMJ286VQ",

  // Supabase project URL, e.g. "https://abcdefgh.supabase.co". Leave "" until created.
  SUPABASE_URL: "https://regquluhhaakaolecrkj.supabase.co",

  // Supabase anon (publishable) key. Public-safe with RLS enabled. Leave "" until created.
  SUPABASE_ANON_KEY: "sb_publishable_BCp9s3PPWyUcX_yyYMNBDQ_oUNtZOjL",

  // TonyAfterDark contact email. Leave "" until Tony provides one.
  // (Do NOT use Hello World contact details here.)
  CONTACT_EMAIL: "",

  // TonyAfterDark WhatsApp number in international format, digits only,
  // e.g. "2010xxxxxxxx". Leave "" until Tony provides one.
  // (Do NOT use Hello World WhatsApp numbers here.)
  WHATSAPP_NUMBER: "201515365328",

  SITE_URL: "https://tony0m.github.io/TonyAfterDark-/",

  FACEBOOK_URL: "https://www.facebook.com/share/1EPLkCbZsT/",
};
