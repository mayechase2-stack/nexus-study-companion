// NEXUS checkout — Supabase Edge Function `checkout` (v24.70: one plan, NEXUS Plus).
//
// POST (signed-in user's Supabase token in Authorization):
//   { plan: "monthly" | "yearly", successUrl?, cancelUrl? }  → { url }  (Stripe Checkout)
//   { action: "portal", returnUrl? }                          → { url }  (Stripe billing portal:
//                                                                 cancel, switch plan, update card)
//   { action: "status" }                                       → { tier, status, plan, renews }
//
// NEXUS Plus = $7.99/month or $59.99/year, with a 7-day free trial for anyone who
// has never had a subscription. Prices come from env, never from the browser.
//
// Secrets (Supabase → Edge Functions → checkout → Secrets):
//   STRIPE_SECRET_KEY        sk_test_… while testing, sk_live_… at launch
//   STRIPE_PRICE_MONTHLY     price_… for $7.99 / month (recurring)
//   STRIPE_PRICE_YEARLY      price_… for $59.99 / year (recurring)
//   TRIAL_DAYS               optional, default 7 (0 turns the trial off)
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY  (automatic)

import Stripe from "https://esm.sh/stripe@16.2.0?target=deno";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRICES: Record<string, string> = {
  monthly: Deno.env.get("STRIPE_PRICE_MONTHLY") ?? "",
  yearly: Deno.env.get("STRIPE_PRICE_YEARLY") ?? "",
};
const TRIAL_DAYS = Math.max(0, Number(Deno.env.get("TRIAL_DAYS") ?? "7") || 0);
// Plus unlocks everything — keep in sync with NEXUS_MODULES in script.js.
const ALL_MODULE_IDS = ["homework", "learn", "capture", "practice", "visual", "writing", "companion", "boosters"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
// Only send people back to our own site.
function safeUrl(u: unknown, origin: string, fallback: string) {
  try { const x = new URL(String(u || ""), origin); return x.origin === origin ? x.toString() : fallback; } catch { return fallback; }
}
async function subRow(uid: string) {
  const r = await fetch(`${SB_URL}/rest/v1/subscriptions?user_id=eq.${uid}&select=stripe_customer_id,stripe_sub_id,status,current_period_end,tier`, {
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  });
  const rows = r.ok ? await r.json() : [];
  return rows?.[0] ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // 1. Who is this? (the webhook credits this account)
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in before subscribing." }, 401);
  const userRes = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
  if (!userRes.ok) return json({ error: "Your session expired — sign in again." }, 401);
  const user = await userRes.json();
  const uid = user?.id;
  if (!uid) return json({ error: "Invalid session." }, 401);
  if (user?.is_anonymous) return json({ error: "Create an account with an email first." }, 400);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const origin = req.headers.get("origin") ?? "https://nexusasc.com";
  const existing = await subRow(uid);
  const live = existing && (existing.status === "active" || existing.status === "trialing" || existing.status === "past_due");

  // 2a. Status (for Settings → Manage my plan)
  if (body?.action === "status") {
    // v24.76 — ask Stripe whether the plan is set to end (canceled in the billing
    // portal but still paid/trialing until the period ends), so the app says
    // "ends Dec 31" instead of "renews Dec 31". Best effort: falls back to the row.
    let cancels = false;
    if (existing?.stripe_sub_id && live) {
      try {
        const sub: any = await stripe.subscriptions.retrieve(existing.stripe_sub_id);
        cancels = !!(sub.cancel_at_period_end || sub.cancel_at);
      } catch { /* keep the stored answer */ }
    }
    return json({ tier: existing?.tier ?? "free", status: existing?.status ?? "none", renews: existing?.current_period_end ?? null, cancels });
  }

  // 2b. Billing portal: cancel, switch monthly ↔ yearly, update card, invoices
  if (body?.action === "portal") {
    if (!existing?.stripe_customer_id) return json({ error: "No subscription found for this account." }, 404);
    try {
      const p = await stripe.billingPortal.sessions.create({
        customer: existing.stripe_customer_id,
        return_url: safeUrl(body?.returnUrl, origin, `${origin}/`),
      });
      return json({ url: p.url });
    } catch (e) {
      return json({ error: (e as Error).message || "Could not open billing." }, 502);
    }
  }

  // 2c. New subscription
  if (live) return json({ error: "You already have NEXUS Plus. Use Manage billing to change it.", reason: "already_subscribed" }, 409);
  const plan = body?.plan === "yearly" ? "yearly" : body?.plan === "monthly" ? "monthly" : "";
  if (!plan) return json({ error: "Pick monthly or yearly." }, 400);
  const price = PRICES[plan];
  if (!price) return json({ error: "Payments aren't set up yet." }, 503);
  // One free trial per person: anyone who has ever had a subscription row skips it.
  const trial = TRIAL_DAYS > 0 && !existing;
  const meta = { user_id: uid, modules: ALL_MODULE_IDS.join(","), plan };
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price, quantity: 1 }],
      client_reference_id: uid,
      ...(existing?.stripe_customer_id ? { customer: existing.stripe_customer_id } : { customer_email: user?.email ?? undefined }),
      metadata: meta,
      subscription_data: { metadata: meta, ...(trial ? { trial_period_days: TRIAL_DAYS } : {}) },
      success_url: safeUrl(body?.successUrl, origin, `${origin}/?checkout=success`),
      cancel_url: safeUrl(body?.cancelUrl, origin, `${origin}/?checkout=cancel`),
      allow_promotion_codes: true,
    });
    return json({ url: session.url, trial });
  } catch (e) {
    return json({ error: (e as Error).message || "Could not start checkout." }, 502);
  }
});
