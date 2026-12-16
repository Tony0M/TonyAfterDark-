// TonyAfterDark — ga-report Supabase Edge Function
// ------------------------------------------------
// Returns REAL Google Analytics 4 numbers for the admin dashboard.
// Nothing is fabricated: if Google or the secrets are not set up,
// this returns an honest error.
//
// How it works:
//   1. The admin dashboard calls this function with the logged-in
//      user's Supabase JWT (Authorization: Bearer <jwt>).
//   2. We verify that JWT and check profiles.role = 'admin'
//      (using the service-role key, which only exists as a secret
//      inside Supabase — never in the website).
//   3. We mint a Google OAuth access token from a GA service account
//      (JWT, RS256, signed with WebCrypto) and call the GA4 Data API:
//      runReport (today / 7d / 30d, country, source/medium, pages)
//      and runRealtimeReport (active users now, by country).
//
// Required Edge Function secrets (Supabase Dashboard > Edge Functions
// > Secrets, or `supabase secrets set ...`):
//   GA_PROPERTY_ID                 numeric GA4 property id, e.g. "123456789"
//                                  (NOT the G- measurement ID)
//   GA_SERVICE_ACCOUNT_EMAIL       e.g. ga-reader@project.iam.gserviceaccount.com
//                                  (add this email as a Viewer in GA4 Admin)
//   GA_SERVICE_ACCOUNT_PRIVATE_KEY the "private_key" value from the
//                                  service-account JSON key file,
//                                  including the BEGIN/END lines.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase
// automatically. NEVER put any of these secrets in config.js or git.
//
// Deploy:  supabase functions deploy ga-report (or push to main — Supabase GitHub integration)
// Full steps: supabase/README-SETUP.md (Part 5)

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/* ---------- Google service-account OAuth (JWT RS256) ---------- */

function base64UrlEncode(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === "string"
    ? new TextEncoder().encode(data)
    : data instanceof Uint8Array
    ? data
    : new Uint8Array(data);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  // Secrets often store the key with literal "\n" instead of newlines.
  const normalized = pem.replace(/\\n/g, "\n");
  const base64 = normalized
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleAccessToken(
  email: string,
  privateKeyPem: string,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: email,
    scope: "https://www.googleapis.com/auth/analytics.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${base64UrlEncode(JSON.stringify(header))}.${
    base64UrlEncode(JSON.stringify(claims))
  }`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const jwt = `${unsigned}.${base64UrlEncode(signature)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(
      `Google token request failed (${res.status}): ${
        data.error_description || data.error || "unknown error"
      }`,
    );
  }
  return data.access_token as string;
}

/* ---------- GA4 Data API ---------- */

async function gaRequest(
  token: string,
  propertyId: string,
  method: "runReport" | "runRealtimeReport",
  body: unknown,
): Promise<any> {
  const res = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:${method}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `GA4 API error (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

// Map a GA report response to plain objects keyed by dimension/metric names.
function rowsToObjects(report: any): Record<string, string | number>[] {
  const dimNames: string[] = (report.dimensionHeaders || []).map((h: any) => h.name);
  const metricNames: string[] = (report.metricHeaders || []).map((h: any) => h.name);
  return (report.rows || []).map((row: any) => {
    const out: Record<string, string | number> = {};
    dimNames.forEach((name, i) => {
      out[name] = row.dimensionValues?.[i]?.value ?? "";
    });
    metricNames.forEach((name, i) => {
      const v = row.metricValues?.[i]?.value ?? "0";
      const n = Number(v);
      out[name] = Number.isNaN(n) ? v : n;
    });
    return out;
  });
}

const CORE_METRICS = [
  { name: "activeUsers" },
  { name: "sessions" },
  { name: "screenPageViews" },
];

async function buildReport(token: string, propertyId: string) {
  const periods: Record<string, { startDate: string; endDate: string }> = {
    today: { startDate: "today", endDate: "today" },
    last7Days: { startDate: "6daysAgo", endDate: "today" },
    last30Days: { startDate: "29daysAgo", endDate: "today" },
  };

  const totals: Record<string, Record<string, string | number>> = {};
  for (const [label, range] of Object.entries(periods)) {
    const report = await gaRequest(token, propertyId, "runReport", {
      dateRanges: [range],
      metrics: CORE_METRICS,
    });
    const rows = rowsToObjects(report);
    totals[label] = rows[0] ?? { activeUsers: 0, sessions: 0, screenPageViews: 0 };
  }

  const last30 = [{ startDate: "29daysAgo", endDate: "today" }];

  const byCountryReport = await gaRequest(token, propertyId, "runReport", {
    dateRanges: last30,
    dimensions: [{ name: "country" }],
    metrics: [{ name: "activeUsers" }, { name: "sessions" }],
    orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
    limit: 20,
  });

  const bySourceReport = await gaRequest(token, propertyId, "runReport", {
    dateRanges: last30,
    dimensions: [{ name: "sessionSourceMedium" }],
    metrics: [{ name: "activeUsers" }, { name: "sessions" }],
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 20,
  });

  const topPagesReport = await gaRequest(token, propertyId, "runReport", {
    dateRanges: last30,
    dimensions: [{ name: "pagePath" }],
    metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
    orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
    limit: 20,
  });

  // Realtime is best-effort: if it fails, still return the main report
  // and say so, instead of failing everything.
  let realtime: unknown = null;
  let realtimeError: string | null = null;
  try {
    const rtTotal = await gaRequest(token, propertyId, "runRealtimeReport", {
      metrics: [{ name: "activeUsers" }],
    });
    const rtCountry = await gaRequest(token, propertyId, "runRealtimeReport", {
      dimensions: [{ name: "country" }],
      metrics: [{ name: "activeUsers" }],
      limit: 20,
    });
    const totalRows = rowsToObjects(rtTotal);
    realtime = {
      activeUsers: totalRows[0]?.activeUsers ?? 0,
      byCountry: rowsToObjects(rtCountry),
    };
  } catch (err) {
    realtimeError = err instanceof Error ? err.message : String(err);
  }

  return {
    generatedAt: new Date().toISOString(),
    totals,
    byCountry: rowsToObjects(byCountryReport),
    bySourceMedium: rowsToObjects(bySourceReport),
    topPages: rowsToObjects(topPagesReport),
    realtime,
    ...(realtimeError ? { realtimeError } : {}),
  };
}

/* ---------- Handler ---------- */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed. Use POST." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: "Server is missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY." }, 500);
    }

    // 1) Require a logged-in user.
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return json({ error: "Missing Authorization token. Sign in to the admin dashboard first." }, 401);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const { data: userData, error: userError } = await admin.auth.getUser(jwt);
    if (userError || !userData?.user) {
      return json({ error: "Invalid or expired session. Sign in again." }, 401);
    }

    // 2) Require role = 'admin'.
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (profileError) {
      return json({ error: `Could not verify admin role: ${profileError.message}` }, 500);
    }
    if (!profile || profile.role !== "admin") {
      return json({ error: "Forbidden: this account is not an admin." }, 403);
    }

    // 3) Require GA secrets.
    const propertyId = (Deno.env.get("GA_PROPERTY_ID") || "").trim();
    const saEmail = (Deno.env.get("GA_SERVICE_ACCOUNT_EMAIL") || "").trim();
    const saKey = Deno.env.get("GA_SERVICE_ACCOUNT_PRIVATE_KEY") || "";
    if (!propertyId || !saEmail || !saKey) {
      return json({
        error:
          "GA secrets are not set on this Edge Function. Set GA_PROPERTY_ID, " +
          "GA_SERVICE_ACCOUNT_EMAIL and GA_SERVICE_ACCOUNT_PRIVATE_KEY " +
          "(see supabase/README-SETUP.md, Part 5).",
      }, 500);
    }
    if (!/^\d+$/.test(propertyId)) {
      return json({
        error:
          "GA_PROPERTY_ID must be the numeric property id (digits only), " +
          "not the G- measurement ID.",
      }, 500);
    }

    // 4) Ask Google for the real numbers.
    const token = await getGoogleAccessToken(saEmail, saKey);
    const report = await buildReport(token, propertyId);
    return json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: message }, 500);
  }
});
