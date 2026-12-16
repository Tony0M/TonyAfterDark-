# TonyAfterDark — Backend & Admin Setup Guide

Plain steps, in order. Do Part 1–3 first (admin dashboard). Parts 4–5 are
analytics. Part 6 is Google Search + uptime alerts.

**Important security rule for every part:**
`config.js` is public — every visitor can read it. Only these go in it:
the GA4 measurement ID (`G-...`), the Supabase Project URL, and the Supabase
**anon** key. **Never** put the Supabase `service_role` key, any Google
private key, or any password in `config.js`, in the website, or in GitHub.

---

## Part 1 — Create the Supabase project (database + login)

1. Go to <https://supabase.com> → **Start your project** → sign in
   (GitHub sign-in is fine).
2. Click **New project**.
   - Name: `tonyafterdark`
   - Database password: make a strong one and save it in your password
     manager. You will rarely need it, but do not lose it.
   - Region: choose the closest to Egypt (for example Frankfurt / EU Central).
3. Wait about 2 minutes while the project is created.

## Part 2 — Create the tables and security rules

1. In your Supabase project, open **SQL Editor** (left menu).
2. Click **New query**.
3. Open the file `supabase/schema.sql` from this project, copy **all** of it,
   paste it into the SQL Editor, and click **Run**.
4. You should see “Success”. This creates:
   - `profiles` (who is admin), `inquiries` (custom-design requests),
     `products`, `site_settings`
   - security rules (RLS): visitors can only send an inquiry and see
     published products; only the admin can read inquiries or change anything
   - a private storage bucket `inquiry-references` for reference images
   - your 10 real Gumroad products, saved as **unpublished drafts** so you
     can review and publish them yourself in the admin dashboard
5. Check the storage bucket: open **Storage** (left menu). You should see
   `inquiry-references`, marked **Private**. If it is missing, run
   `schema.sql` again — it is safe to re-run.

## Part 3 — Your admin login

1. In Supabase, open **Authentication → Users → Add user → Create new user**.
   - Email: the email you want for TonyAfterDark admin.
   - Password: a strong password only you know.
   - Turn **Auto Confirm User** ON (so you do not need a confirmation email).
2. Open **SQL Editor → New query**, paste this, replace the email with yours,
   and click **Run**:

   ```sql
   insert into public.profiles (id, email, role)
   select id, email, 'admin' from auth.users
   where email = 'YOUR-EMAIL-HERE'
   on conflict (id) do update set role = 'admin';
   ```

3. Get your public keys: **Project Settings → API** (in newer dashboards:
   **Settings → API Keys**). Copy:
   - **Project URL** — looks like `https://abcdefgh.supabase.co`
   - **anon public** key — a long key starting with `eyJ...`
     (this one is safe in the website because the security rules protect
     the data. The `service_role` key on the same page is **secret** —
     never copy it into the website.)
4. Open `config.js` and fill in:

   ```js
   SUPABASE_URL: "https://abcdefgh.supabase.co",
   SUPABASE_ANON_KEY: "eyJ...your-anon-key...",
   ```

5. Publish the updated site files (including `config.js`, `admin.html`,
   `admin.js`, `admin.css`, `privacy.html`) the same way the site is
   published now, then open:
   `https://tony0m.github.io/TonyAfterDark-/admin.html`
6. Sign in with your email + password. You should see the dashboard:
   Overview, Inquiries, Products, Settings, Analytics.
7. In **Products**, check the 10 seeded products, add image URLs if you
   want, and click **Publish** on the ones you want on the site.

If you see “Access denied”, the email in step 2 does not match your login
email. Fix the email and run that SQL again.

## Part 4 — Google Analytics 4 (visitor numbers)

1. Go to <https://analytics.google.com> → **Admin** (gear icon) →
   **Create → Property**.
   - Property name: `TonyAfterDark`
   - Time zone: Cairo. Currency: USD.
2. Create a **Web** data stream:
   - Website URL: `https://tony0m.github.io/TonyAfterDark-/`
   - Stream name: `TonyAfterDark website`
3. Copy the **Measurement ID** — it looks like `G-XXXXXXXXXX`.
4. Put it in `config.js`:

   ```js
   GA4_MEASUREMENT_ID: "G-XXXXXXXXXX",
   ```

5. Publish the site. Visitors are counted **only after they accept** the
   cookie banner — that is correct and legal.
6. To watch visitors live: Google Analytics → **Reports → Realtime**.
   Numbers start from the day you connect it; there is no old data.

## Part 5 — Analytics inside the admin dashboard (Edge Function)

This is optional. It lets the admin **Analytics** tab show GA4 numbers
without opening Google Analytics. It needs the Supabase CLI on a computer.

### 5a. Create a Google service account (a robot reader for GA)

1. Go to <https://console.cloud.google.com> → create/select a project
   (name it `tonyafterdark`).
2. **APIs & Services → Library** → search **Google Analytics Data API** →
   **Enable**.
3. **IAM & Admin → Service Accounts → Create service account**
   - Name: `ga-reader`
   - No project roles are needed. Click **Done**.
4. Open the new service account → **Keys → Add key → Create new key → JSON**.
   A JSON file downloads. Keep it private — never upload it to GitHub.
   Inside it you need two values: `client_email` and `private_key`.
5. Give the robot permission to read your analytics:
   Google Analytics → **Admin → Property access management → + → Add users**
   → paste the `client_email` → role **Viewer** → Add.
6. Find your numeric **Property ID**: Google Analytics → **Admin →
   Property settings**. It is digits only (for example `123456789`).
   It is **not** the `G-...` measurement ID.

### 5b. Deploy the function and set its secrets

Install the Supabase CLI (<https://supabase.com/docs/guides/cli>), then
from this project folder run:

```bash
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase functions deploy ga-report
```

Your project ref is the part before `.supabase.co` in your Project URL.

Then set the three secrets (use the real values from step 5a):

```bash
supabase secrets set GA_PROPERTY_ID="123456789"
supabase secrets set GA_SERVICE_ACCOUNT_EMAIL="ga-reader@your-project.iam.gserviceaccount.com"
supabase secrets set GA_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

For the private key, copy the full `private_key` value from the JSON file,
keeping the `\n` parts exactly as they are in the file.

Then open the admin dashboard → **Analytics → Load report here**.
You should see real numbers: today / 7 days / 30 days, countries, sources,
top pages, and realtime active users. If you see an error, the message is
the real reason (most often: the service-account email was not added as a
GA Viewer, or a secret is missing).

## Part 6 — Google Search Console + uptime alerts

### Search Console (so Google finds the site)

1. Go to <https://search.google.com/search-console> → **Add property** →
   choose **URL prefix** → enter `https://tony0m.github.io/TonyAfterDark-/`
2. Choose the **HTML tag** verification method. Google gives you a tag like
   `<meta name="google-site-verification" content="...">`.
   That tag must be added inside the `<head>` of `index.html` and the site
   published, then click **Verify**. (Ask Mohsen to add the tag — send him
   the exact tag Google shows you. Do not guess it.)
3. After verifying: **Sitemaps** → submit `sitemap.xml`.

### Uptime alerts (know immediately if the site goes down)

Two layers, both free:

1. **GitHub workflow** (already in this project:
   `.github/workflows/uptime-check.yml`). Once these files are in the
   GitHub repo, it checks the site every 30 minutes. If the site is down,
   the job fails and GitHub emails you. You can also run it by hand:
   repo → **Actions → Uptime check → Run workflow**.
   Note: GitHub can delay scheduled checks, so also do layer 2.
2. **UptimeRobot** (recommended): <https://uptimerobot.com> → free account →
   **Add New Monitor** → type **HTTP(s)** → URL
   `https://tony0m.github.io/TonyAfterDark-/` → interval 5 minutes →
   add your email for alerts.

The admin dashboard Overview also shows a live website check from your
browser (ONLINE / REACHABLE / UNKNOWN + response time). That is a quick
manual check, not 24/7 monitoring.

---

## Contact details still needed from Tony

`config.js` has two empty values waiting for you:

```js
CONTACT_EMAIL: "",     // TonyAfterDark email (not Hello World)
WHATSAPP_NUMBER: "",   // TonyAfterDark WhatsApp, international format, digits only
```

Send Mohsen the real TonyAfterDark email and WhatsApp number and they will
be added. Until then the site uses Facebook for contact. Do **not** use
Hello World numbers for TonyAfterDark.

---

## Test checklist (after setup)

- [ ] `admin.html` with empty `config.js` shows “not connected” + setup
      steps (no fake login, no fake numbers).
- [ ] After Part 3, sign in works and the dashboard opens.
- [ ] A wrong password is rejected; a non-admin account sees “Access denied”.
- [ ] Submit a test custom-design inquiry on the website → it appears in
      admin **Inquiries** with status **New**.
- [ ] Open the inquiry: change status, add internal notes + quoted price,
      save, refresh — changes are still there.
- [ ] If the test inquiry had a reference image, it shows in the inquiry.
- [ ] **Products**: publish one product → it is readable by the public site;
      unpublish it → it disappears for visitors.
- [ ] **Settings**: save an announcement → reload admin → it is still saved.
- [ ] Analytics: accept the cookie banner on the site, then check GA4
      **Realtime** shows your visit.
- [ ] If Part 5 is done: admin **Analytics → Load report here** shows
      real numbers (or a real error you can fix).
- [ ] `privacy.html` opens and links back home.
- [ ] GitHub **Actions → Uptime check → Run workflow** passes (site online).

## Security notes (read once, remember forever)

- The **anon key** in `config.js` is public on purpose. The database
  security rules (RLS in `schema.sql`) are what protect the data.
- The **service_role key** bypasses all security. It lives only inside
  Supabase (Edge Functions get it automatically). Never put it in
  `config.js`, the website, GitHub, or chat messages.
- The **Google private key** lives only as an Edge Function secret.
  Never commit the service-account JSON file.
- Use a strong, unique password for the admin login. Anyone with that
  login can read customer inquiries.
- Customer reference images are in a **private** bucket. Only the admin
  can open them, through short-lived signed links.
