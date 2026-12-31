# NEXUS — Paid Launch Runbook (one plan: Free + NEXUS Plus)

**Rewritten 2026-12-24 (v24.76).** The old version described the retired $2.50-per-module pricing and the `ENFORCE_MODULES` switch. **Do not set `ENFORCE_MODULES`** — that switch is gone; under one-plan pricing it would have blocked every free student.

**Pricing:** Free = every study tool with a daily AI limit. **NEXUS Plus** = $7.99/month or $59.99/year, 7-day free trial (once per person), no daily limits, companion + shop extras.

Project ref: `hmgouywiiqukisupqbsq` · Functions: `https://hmgouywiiqukisupqbsq.supabase.co/functions/v1/`

Chase does dashboard steps (and types every secret himself). Claude does code, the `FREE_BETA` flip and verification.

---

## Phase 0 — Done
- [x] 13+ age gate, Privacy Policy + Terms (v24.48–v24.50).
- [x] One-plan checkout + plan screen + billing portal (v24.70).
- [x] AI models off gpt-4o: live server answers with **gpt-6-luna** (text) and **gpt-6.1-terra** (pictures) via the `MODEL_*` secrets. Personal-key path mapped too (v24.76).
- [x] **Stripe TEST mode, end to end (2026-12-24):** NEXUS Plus product + both prices, customer portal, webhook (5 events), Supabase secrets, `checkout` + `stripe-webhook` deployed (webhook Verify JWT **off**). Test purchase → trial → webhook → Plus → cancel in portal → recorded. Webhook bugs found and fixed (commit 2f1d9c2).
- [x] Migrations 0001–0013 run.

## Phase 1 — Before launch (Chase)
1. [ ] **Stripe → Activate payments** (business details, identity, bank for payouts). Can take days — start early.
2. [x] **Supabase → SQL Editor:** ran `supabase/migrations/0014_daily_free_limits.sql` (the daily counter; table renamed `ai_free_daily` — an old 0001 view already uses the name `ai_daily`). Done 2026-12-26.
3. [ ] **Redeploy `ai`** (Edge Functions → ai → Code → paste `supabase/functions/ai/index.ts` → Deploy). Safe during beta: the daily limit stays off until `PAID_LAUNCH=true`.
4. [ ] **Redeploy `checkout`** (same steps, `supabase/functions/checkout/index.ts`) — adds "ends Dec 31" vs "renews" after a cancel.
5. [x] Free daily limits DECIDED 2026-12-26: **30 AI calls/day ≈ 10 Math Lab problems** (each is 3 calls), of which **3 can be picture scans** (1 call each). These are the code defaults. Change any time with the `ai` secrets `FREE_DAILY_LIMIT` / `FREE_DAILY_VISION_LIMIT` — no redeploy.
6. [ ] **Invite a friend (v24.77):** run `supabase/migrations/0015_referrals.sql` in the SQL Editor, then **redeploy `stripe-webhook`** (`supabase/functions/stripe-webhook/index.ts`, keep Verify JWT **off**). Rules (Chase, 2026-12-26): inviter gets **$10 off one yearly payment** once a friend they invited makes their **first paid** Plus payment; **max one reward per account**; friend gets nothing extra (normal 7-day trial). The Stripe coupon `nexus-invite-10` is created automatically by the webhook (test and live). No new webhook events needed.

## Phase 2 — Launch day: Stripe LIVE mode (Chase)
In Stripe, switch off Test mode / sandbox, then repeat what we did in test:
1. [ ] Product **NEXUS Plus** with **$7.99/month** and **$59.99/year** recurring prices (no Stripe-side trial — the app adds the 7 days). Copy both `price_` IDs.
2. [ ] Settings → Billing → **Customer portal**: allow cancel, switch monthly ↔ yearly, update payment method. Save.
3. [ ] Workbench → **Webhooks → Add destination**: URL `https://hmgouywiiqukisupqbsq.supabase.co/functions/v1/stripe-webhook`, events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`. Copy the `whsec_` signing secret.
4. [ ] Copy the live **secret key** (`sk_live_`).
5. [ ] **Supabase → Edge Functions → Secrets:** replace `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY`, `STRIPE_WEBHOOK_SECRET` with the live values ("Replace secret" each).
6. [ ] Same Secrets page: add **`PAID_LAUNCH` = `true`** (turns on the free daily limit).

## Phase 3 — Go live (Claude)
1. [ ] Set `FREE_BETA = false` in `script.js`, UPDATE_LOG entry, bump cache tags, push, verify live.

## Phase 4 — Smoke test (together, right after)
1. [ ] Fresh/incognito window: sign up 13+ → works; under-13 → blocked.
2. [ ] Free account: AI works; after the daily limit → "You've used today's free AI answers" + the Plus screen.
3. [ ] Start the trial with a **real card** (cancel in the portal right after; nothing is charged during the trial).
4. [ ] Account shows NEXUS Plus (trial) with the end date; daily limit gone.
5. [ ] Stripe → Webhooks → the destination shows **200** deliveries.

## Rollback
Any one of these makes NEXUS free again in under a minute:
- `ai` secret **`PAID_LAUNCH` = `false`** (removes the daily limit; no redeploy), and/or
- Claude sets `FREE_BETA = true` and pushes.

## Facts worth remembering
- Owner accounts are never limited and the webhook never changes an owner's tier.
- Restore owner if ever needed (SQL Editor, not a function editor): `update public.profiles set tier='owner' where id='<your user id>';`
- The webhook must keep **Verify JWT OFF**. Check: a POST with no headers must answer `No signature` (400), not 401.
- Speed limits (v24.76 defaults): 24 AI calls/min per student, 150/min per IP (a class on school Wi-Fi shares one IP). Secrets `PER_MIN_LIMIT` / `IP_PER_MIN_LIMIT` override.
- Monthly backstops still apply (`FREE_MONTHLY_LIMIT` 1500, `PAID_MONTHLY_LIMIT` 6000) plus the OpenAI spend cap.
