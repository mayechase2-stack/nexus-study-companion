// NEXUS Stripe webhook — Supabase Edge Function `stripe-webhook`.
//
// Stripe calls this URL when a payment/subscription changes. It verifies the
// signature (so nobody can forge "user X paid"), then writes the VERIFIED
// entitlement into Supabase. This table — not the browser — is the source of
// truth for what a user has paid for; the `ai` function and feature gates read it.
//
// Deploy WITHOUT JWT verification (it's called by Stripe, not a logged-in user):
//   supabase functions deploy stripe-webhook --no-verify-jwt
//
// Env vars (Supabase → Edge Functions → stripe-webhook → Secrets):
//   STRIPE_SECRET_KEY          (secret)
//   STRIPE_WEBHOOK_SECRET      (secret — from the Stripe webhook endpoint page)
//   SUPABASE_URL               (auto)
//   SUPABASE_SERVICE_ROLE_KEY  (auto)
//
// REQUIREMENT on the checkout side: when you create the Checkout Session (in the
// `checkout` function), set BOTH of these so this webhook can link the payment
// to the account and the modules bought:
//   client_reference_id: <supabase user id>
//   subscription_data: { metadata: { user_id: <id>, modules: "math,science,..." } }

import Stripe from "https://esm.sh/stripe@16.2.0?target=deno";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});
const WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Write entitlement to BOTH subscriptions (full record) and profiles (the fast
// path the ai function reads). Uses the service-role key (bypasses RLS).
async function writeEntitlement(row: {
  user_id: string;
  stripe_customer_id?: string | null;
  stripe_sub_id?: string | null;
  tier: string;
  modules: string[];
  status: string;
  current_period_end?: string | null;
}) {
  const headers = {
    "Content-Type": "application/json",
    apikey: SERVICE,
    Authorization: `Bearer ${SERVICE}`,
    Prefer: "resolution=merge-duplicates",
  };
  await fetch(`${SB_URL}/rest/v1/subscriptions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }),
  });
  // Never touch an OWNER's profile tier — owner (unlimited AI + admin access) outranks
  // any subscription, so an owner test purchase must not downgrade it to "paid".
  await fetch(`${SB_URL}/rest/v1/profiles?id=eq.${row.user_id}&tier=neq.owner`, {
    method: "PATCH",
    headers: { ...headers, Prefer: "return=minimal" },
    body: JSON.stringify({ tier: row.tier, modules: row.modules }),
  });
}

// Renewal / trial-end date. Stripe's newer API versions moved current_period_end
// from the subscription onto its items, so read every place it can live and never
// throw (an exception here used to skip the whole write).
function periodEnd(sub: any): string | null {
  const t = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? sub?.trial_end ?? null;
  return typeof t === "number" && t > 0 ? new Date(t * 1000).toISOString() : null;
}
// ── v24.77 — Invite a friend: $10 off one yearly payment (max one per account) ──
// The coupon is created in Stripe automatically the first time it's needed, so it
// works in test mode and live mode with no dashboard setup.
const REFERRAL_COUPON = "nexus-invite-10";
const SB_HEADERS = { "Content-Type": "application/json", apikey: SERVICE, Authorization: `Bearer ${SERVICE}` };
async function sbGet(path: string): Promise<any[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: SB_HEADERS });
  return r.ok ? await r.json() : [];
}
async function sbPatch(path: string, body: unknown): Promise<any[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: "PATCH",
    headers: { ...SB_HEADERS, Prefer: "return=representation" },
    body: JSON.stringify(body),
  });
  return r.ok ? await r.json() : [];
}
async function ensureCoupon() {
  try { await stripe.coupons.retrieve(REFERRAL_COUPON); return; } catch { /* create it */ }
  try {
    await stripe.coupons.create({ id: REFERRAL_COUPON, amount_off: 1000, currency: "usd", duration: "once", name: "Friend invite — $10 off" });
  } catch (e) {
    // Another event may have created it at the same moment — fine if it exists now.
    await stripe.coupons.retrieve(REFERRAL_COUPON).catch(() => { throw e; });
  }
}
const isLive = (s: string) => s === "active" || s === "trialing" || s === "past_due";
const isYearly = (sub: any) => sub?.items?.data?.[0]?.price?.recurring?.interval === "year";

// Put a waiting reward on this YEARLY subscription (the next yearly payment is $10 less).
// Monthly plans keep the reward waiting until the person switches to yearly.
async function applyPendingReward(uid: string, sub: any) {
  if (!sub?.id || !isLive(sub.status) || !isYearly(sub)) return;
  // Claim the reward first (only one event can win), then tell Stripe.
  const won = await sbPatch(`referral_rewards?user_id=eq.${uid}&applied_at=is.null`, { applied_at: new Date().toISOString(), applied_to: sub.id });
  if (!won.length) return;   // no reward waiting (or already used)
  try {
    await ensureCoupon();
    const keep = (sub.discounts ?? []).map((d: any) => ({ discount: typeof d === "string" ? d : d.id })).filter((d: any) => d.discount);
    await stripe.subscriptions.update(sub.id, { discounts: [...keep, { coupon: REFERRAL_COUPON }], proration_behavior: "none" } as any);
  } catch (e) {
    console.error("referral discount failed — reward kept for next time:", (e as Error).message);
    await sbPatch(`referral_rewards?user_id=eq.${uid}`, { applied_at: null, applied_to: null });
  }
}

// The invited friend just made their first real payment → the inviter earns $10 off.
async function qualifyReferral(inviteeUid: string) {
  const rows = await sbPatch(`referrals?invitee_id=eq.${inviteeUid}&qualified_at=is.null`, { qualified_at: new Date().toISOString() });
  const referrer = rows?.[0]?.referrer_id as string | undefined;
  if (!referrer) return;
  // One reward per account, ever (primary key on user_id) — later invites don't add more.
  await fetch(`${SB_URL}/rest/v1/referral_rewards`, {
    method: "POST",
    headers: { ...SB_HEADERS, Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: referrer, invitee_id: inviteeUid }),
  });
  // If the inviter already has a yearly plan, put the $10 on it now.
  const s = (await sbGet(`subscriptions?user_id=eq.${referrer}&select=stripe_sub_id,status`))?.[0];
  if (s?.stripe_sub_id && isLive(s.status)) {
    try { await applyPendingReward(referrer, await stripe.subscriptions.retrieve(s.stripe_sub_id)); }
    catch (e) { console.error("referrer subscription lookup failed:", (e as Error).message); }
  }
}

// Write the entitlement from a subscription's REAL state (trialing / active / …).
async function writeFromSub(sub: any, fallbackUid?: string | null) {
  const uid = (sub?.metadata?.user_id as string) || fallbackUid;
  if (!uid) return;
  // Invites (best effort — never block the entitlement write).
  try {
    if (sub.status === "active") await qualifyReferral(uid);   // "active" = paid (trial is "trialing")
    await applyPendingReward(uid, sub);
  } catch (e) {
    console.error("referral step failed:", (e as Error).message);
  }
  const modules = (sub?.metadata?.modules ?? "").split(",").map((m: string) => m.trim()).filter(Boolean);
  const active = isLive(sub.status);
  await writeEntitlement({
    user_id: uid,
    stripe_customer_id: (typeof sub.customer === "string" ? sub.customer : sub.customer?.id) ?? null,
    stripe_sub_id: sub.id,
    tier: active ? "paid" : "free",
    modules: active ? modules : [],
    status: sub.status,
    current_period_end: periodEnd(sub),
  });
}

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("No signature", { status: 400 });

  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, sig, WEBHOOK_SECRET);
  } catch (err) {
    return new Response(`Signature verification failed: ${(err as Error).message}`, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        const uid = s.client_reference_id ?? (s.metadata?.user_id as string);
        const modules = (s.metadata?.modules ?? "").split(",").map((m) => m.trim()).filter(Boolean);
        if (!uid) break;
        // Events can arrive in any order. Re-read the subscription from Stripe so a
        // late checkout.session.completed can't overwrite "trialing" with "active".
        if (s.subscription) {
          try {
            const sub = await stripe.subscriptions.retrieve(s.subscription as string);
            await writeFromSub(sub, uid);
            break;
          } catch (e) {
            console.error("subscription retrieve failed:", (e as Error).message);
          }
        }
        await writeEntitlement({
          user_id: uid,
          stripe_customer_id: (s.customer as string) ?? null,
          stripe_sub_id: (s.subscription as string) ?? null,
          tier: "paid",
          modules,
          status: "active",
        });
        break;
      }
      // v24.70 — created arrives right after checkout (status "trialing" during the 7-day trial)
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        await writeFromSub(event.data.object);
        break;
      }
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const uid = sub.metadata?.user_id as string;
        if (uid) {
          await writeEntitlement({
            user_id: uid,
            stripe_customer_id: sub.customer as string,
            stripe_sub_id: sub.id,
            tier: "free",
            modules: [],
            status: "canceled",
          });
        }
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        // Newer Stripe API versions moved subscription_details under invoice.parent.
        const uid = ((inv as any).subscription_details?.metadata?.user_id
          ?? (inv as any).parent?.subscription_details?.metadata?.user_id ?? null) as string | null;
        if (uid) {
          await fetch(`${SB_URL}/rest/v1/subscriptions?user_id=eq.${uid}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              apikey: SERVICE,
              Authorization: `Bearer ${SERVICE}`,
              Prefer: "return=minimal",
            },
            body: JSON.stringify({ status: "past_due", updated_at: new Date().toISOString() }),
          });
        }
        break;
      }
    }
  } catch (err) {
    // Log but still 200 so Stripe doesn't hammer retries for a transient DB blip;
    // Stripe keeps the event and you can replay from the dashboard if needed.
    console.error("webhook handler error:", (err as Error).message);
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
