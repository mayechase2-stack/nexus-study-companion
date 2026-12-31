// NEXUS hosted-AI proxy — Supabase Edge Function `ai`.
//
// This is the SINGLE server-side chokepoint for all hosted AI. Every protection
// lives here because the client cannot be trusted (anyone can POST to this URL
// directly). In order, each request must pass:
//   1. Auth      — a valid Supabase JWT (rejects anonymous callers to the raw URL)
//   2. Size caps — body size, message length, and max_tokens are clamped
//   3. Model     — the client asks for a TIER ("gpt-4o" = strong, "gpt-4o-mini" =
//                  fast); the server maps it to the real model via MODEL_* secrets
//                  (switchable with no redeploy). Owner may force a model for tests.
//   4. Rate/limit — per-user/min, per-IP/min, and per-user monthly allotment (ai_gate)
//   5. Moderation — OpenAI moderation on the input, FAIL-CLOSED for the minor audience
//   6. Call OpenAI, moderate the output, return { content, used, limit }
//
// Env vars (Supabase → Edge Functions → ai → Secrets):
//   OPENAI_API_KEY            (secret)
//   SUPABASE_URL              (auto-provided)
//   SUPABASE_ANON_KEY         (auto-provided)
//   SUPABASE_SERVICE_ROLE_KEY (auto-provided) — used for usage tables via RLS bypass
//   ANON_MONTHLY_LIMIT        (optional, default 10)    — anonymous/unverified email (trial)
//   FREE_MONTHLY_LIMIT        (optional, default 1500)  — email-verified free accounts
//   PAID_MONTHLY_LIMIT        (optional, default 6000)  — paid accounts
//   PAID_LAUNCH               (optional, default false) — turns on the FREE daily limits
//   FREE_DAILY_LIMIT          (optional, default 30)    — AI calls per day, free accounts (Math Lab = 3 per problem)
//   FREE_DAILY_VISION_LIMIT   (optional, default 3)     — picture calls per day, free accounts
//   PER_MIN_LIMIT             (optional, default 24)
//   IP_PER_MIN_LIMIT          (optional, default 150 — schools share one IP)
//
// How the limits work together (see docs/BACKEND_SETUP.md for the full reasoning):
//   - PER_MIN / IP_PER_MIN are the real script-stopper — a burst can't exceed them.
//   - The monthly caps bound cost + account-farming, NOT script speed.
//   - Anonymous accounts are cheap to mint, so their cap is LOW (each fake account
//     is worth ~pennies). The generous cap unlocks only with a verified email,
//     which is expensive to mass-create; per-IP limits + Turnstile blunt bulk signup.
//   - The OpenAI hard spend cap (set in the OpenAI billing dashboard) is the
//     absolute backstop no matter what.
// STRICT policy (v19.7): ANON_MONTHLY defaults to 0 — a CONFIRMED email is
// required for any AI. Verified accounts get FREE_MONTHLY; the per-IP cap only
// matters if ANON_MONTHLY is ever raised back above 0 for a taster.

const OPENAI_KEY = Deno.env.get("OPENAI_API_KEY")!;
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// v19.7 — STRICT: no AI at all without a CONFIRMED email. Default 0 means
// anonymous accounts AND signed-up-but-unconfirmed accounts get zero AI; a
// confirmed email unlocks FREE_MONTHLY. Anonymous/unverified accounts are
// near-free to mint, so gating them entirely is the strongest account-farming
// defense. To re-enable a small taster later, raise this (e.g. 2) — via the
// ANON_MONTHLY_LIMIT secret in Supabase, no redeploy needed.
// v24.76 — ONE PLAN (Free + NEXUS Plus) replaced build-your-plan modules, so the
// old ENFORCE_MODULES module lock is GONE: it refused any account that owned no
// modules, which under one-plan pricing is every free student. The paywall is now
// the FREE DAILY LIMIT below. It is OFF during the beta; set PAID_LAUNCH=true in
// this function's Secrets on launch day (no redeploy needed). Needs migration 0014.
const PAID_LAUNCH = (Deno.env.get("PAID_LAUNCH") ?? "false").toLowerCase() === "true";
const FREE_DAILY = parseInt(Deno.env.get("FREE_DAILY_LIMIT") ?? "30", 10);
const FREE_DAILY_VISION = parseInt(Deno.env.get("FREE_DAILY_VISION_LIMIT") ?? "3", 10);
const ANON_MONTHLY = parseInt(Deno.env.get("ANON_MONTHLY_LIMIT") ?? "0", 10);
const FREE_MONTHLY = parseInt(Deno.env.get("FREE_MONTHLY_LIMIT") ?? "1500", 10);
const PAID_MONTHLY = parseInt(Deno.env.get("PAID_MONTHLY_LIMIT") ?? "6000", 10);
// v24.76 — was 12/20. One Math Lab problem = 3 AI calls (answer + exact check + one more), so 12/min
// tripped "going a little fast" for a student working at normal speed; and a whole class on
// one school network shares ONE IP, so 20/min per IP blocked classrooms. Secrets override.
const PER_MIN = parseInt(Deno.env.get("PER_MIN_LIMIT") ?? "24", 10);
const IP_PER_MIN = parseInt(Deno.env.get("IP_PER_MIN_LIMIT") ?? "150", 10);
// v19.3 — per-IP MONTHLY cap for the unverified tier (anti account-farming:
// clearing the browser mints a fresh anon account, but they share an IP). Only
// applied to unverified callers; a verified email escapes it entirely. Requires
// migration 0005_ip_month_cap.sql. Override live via IP_ANON_MONTHLY_LIMIT.
const IP_ANON_MONTHLY = parseInt(Deno.env.get("IP_ANON_MONTHLY_LIMIT") ?? "25", 10);

// v24.58 — MODEL MAP. gpt-4o / gpt-4o-mini SNAPSHOTS SHUT DOWN 2027-01-14
// (OpenAI deprecations page). The client keeps asking for "gpt-4o" (strong) or
// "gpt-4o-mini" (fast); the server decides which real model that means. Change
// models with Secrets only (no redeploy):
//   MODEL_STRONG  — math / tutoring / grading          (text that must be right)
//   MODEL_FAST    — quick helpers, flashcards, recaps
//   MODEL_VISION  — any request that contains an image (Live Vision, scans)
//   REASONING_EFFORT — for reasoning models (gpt-6*/gpt-5*/o*): default "low"
// Safety net: if no secret is set, the defaults flip to the GPT-6 family on
// 2027-01-10, before the old snapshots are switched off.
const OLD_MODELS_GONE = Date.now() >= Date.UTC(2027, 0, 10);
const MODEL_STRONG = Deno.env.get("MODEL_STRONG") || (OLD_MODELS_GONE ? "gpt-6-luna" : "gpt-4o");
const MODEL_FAST = Deno.env.get("MODEL_FAST") || (OLD_MODELS_GONE ? "gpt-6-luna" : "gpt-4o-mini");
const MODEL_VISION = Deno.env.get("MODEL_VISION") || (OLD_MODELS_GONE ? "gpt-6.1-terra" : "gpt-4o");
const REASONING_EFFORT = Deno.env.get("REASONING_EFFORT") || "low";
// Models anyone's request may land on (via the map above) …
const ALLOWED_MODELS = new Set(["gpt-4o", "gpt-4o-mini", "gpt-6-luna", "gpt-6.1-terra"]);
// … and the extra ones only the OWNER may force for accuracy bake-offs.
const OWNER_TEST_MODELS = new Set([...ALLOWED_MODELS, "gpt-6.2-sol", "gpt-6.2-astra"]);
const EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "max"]);
// Reasoning models take max_completion_tokens (which ALSO pays for the hidden
// thinking) and reject a custom temperature.
function isReasoningModel(m: string) { return /^(gpt-6|gpt-5|o\d)/.test(m); }

const MAX_BODY_BYTES = 3_000_000;  // ~3 MB — detailed Live Vision graph screenshots can exceed 600 KB; still blocks true abuse
const MAX_OUTPUT_TOKENS = 1500;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// Pull plain text out of the OpenAI messages array (content may be a string OR an
// array of {type:'text'|'image_url', ...} parts for vision). Images are ignored
// for moderation text but their presence forces gpt-4o.
// v24.66 — also return what the STUDENT wrote (role "user") and their latest message.
// Moderation reads only the student's words: the system prompt is NEXUS's own text,
// and the app adds the student's last few questions to it as "memory" — so one
// flagged question used to trip the filter on every request after it.
function msgText(c: any): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.filter((p: any) => p?.type === "text").map((p: any) => p.text ?? "").join(" ");
  return "";
}
function extractText(messages: any[]): { text: string; hasImage: boolean; userText: string; lastUser: string } {
  let text = "", userText = "", lastUser = "";
  let hasImage = false;
  for (const m of messages ?? []) {
    const c = m?.content;
    const t = msgText(c);
    text += " " + t;
    if (m?.role === "user") { userText += " " + t; lastUser = t; }
    if (Array.isArray(c) && c.some((p: any) => p?.type === "image_url")) hasImage = true;
  }
  return { text: text.trim(), hasImage, userText: userText.trim(), lastUser: lastUser.trim() };
}

// v24.63 — SCHOOL-AWARE MODERATION. The old check blocked on the moderation API's
// overall `flagged` bit, which fires on ANY violence — so "Who narrates To Kill a
// Mockingbird?" and "Who was driving the car that kills Myrtle?" came back as
// "I can't help with that one", and war / slavery / Holocaust answers were at risk.
// Literature and history are full of violence; that's schoolwork. We now block by
// CATEGORY: always for sexual content involving minors, self-harm instructions,
// violent-crime instructions, and threats; by score for sexual content, graphic
// gore and drug/crime how-to. Plain "violence", "hate" and "harassment" mentions
// (a book's plot, a war, a civil-rights lesson) pass. Self-harm intent in what a
// student TYPES gets a caring reply with the 988 Lifeline, not a "blocked" error.
const MOD_HARD = ["sexual/minors", "self-harm/instructions", "illicit/violent", "hate/threatening", "harassment/threatening"];
const MOD_SCORE_IN: Record<string, number> = { "sexual": 0.6, "violence/graphic": 0.85, "illicit": 0.85, "self-harm/intent": 0.5, "self-harm": 0.85 };
const MOD_SCORE_OUT: Record<string, number> = { "sexual": 0.6, "violence/graphic": 0.95, "illicit": 0.9, "self-harm/intent": 0.6, "self-harm": 0.9 };
async function moderate(input: string, out = false): Promise<{ ok: boolean; flagged: boolean; selfHarm: boolean; cats: string[] }> {
  // FAIL-CLOSED: if the moderation call errors, treat as NOT ok (block) — for a
  // minor audience we never let unmoderated input through on an error.
  try {
    const r = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({ model: "omni-moderation-latest", input: input.slice(0, 8000) }),
    });
    if (!r.ok) return { ok: false, flagged: false, selfHarm: false, cats: [] };
    const d = await r.json();
    const res = d?.results?.[0] ?? {};
    const c = res.categories ?? {}, s = res.category_scores ?? {};
    const lim = out ? MOD_SCORE_OUT : MOD_SCORE_IN;
    const cats = [
      ...MOD_HARD.filter((k) => c[k] === true),
      ...Object.keys(lim).filter((k) => typeof s[k] === "number" && s[k] >= lim[k]),
    ];
    const selfHarm = cats.some((k) => k.startsWith("self-harm"));
    return { ok: true, flagged: cats.length > 0, selfHarm, cats };
  } catch {
    return { ok: false, flagged: false, selfHarm: false, cats: [] };
  }
}
const CARE_MSG = "It sounds like you might be going through something really hard. You don't have to handle it alone. If you're in the U.S., you can call or text 988 (Suicide & Crisis Lifeline) any time, day or night — it's free and confidential. If you're in danger right now, call 911. Talking to a trusted adult — a parent, a teacher, or a school counselor — can help too.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // ── 1. Auth ────────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to use NEXUS AI." }, 401);

  const userRes = await fetch(`${SB_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: ANON },
  });
  if (!userRes.ok) return json({ error: "Your session expired — sign in again." }, 401);
  const user = await userRes.json();
  const uid = user?.id;
  if (!uid) return json({ error: "Invalid session." }, 401);

  // ── 2. Size caps ───────────────────────────────────────────────────────
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Request too large." }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ error: "Bad request." }, 400); }
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length) return json({ error: "No messages." }, 400);

  const { text, hasImage, userText, lastUser } = extractText(messages);
  // v24.68 — was 24,000: the Teaching Board prompt alone is ~17k characters, so a lesson
  // conversation hit "Message too long" after a couple of follow-ups. 60k chars ≈ 15k tokens.
  if (text.length > 60_000) return json({ error: "Message too long." }, 413);

  // ── 3. Model routing ───────────────────────────────────────────────────
  // The client names a tier; map it to the configured model. Images always go
  // to the vision model. (Owner test override is applied after the tier lookup.)
  const askedTier = String(body?.model ?? "gpt-4o-mini");
  let model = hasImage ? MODEL_VISION : (askedTier === "gpt-4o" ? MODEL_STRONG : MODEL_FAST);
  if (!ALLOWED_MODELS.has(model)) model = hasImage ? "gpt-4o" : "gpt-4o-mini";

  // ── 4. Entitlement + rate/limit gate ───────────────────────────────────
  // Base allotment on email verification: anonymous / unconfirmed accounts get
  // the small ANON allotment (farming defense); a confirmed email unlocks FREE.
  const emailVerified = !!user?.email_confirmed_at && user?.is_anonymous !== true;
  let monthlyLimit = emailVerified ? FREE_MONTHLY : ANON_MONTHLY;
  let tier = "free";
  let ownedModules: string[] = [];
  try {
    const pr = await fetch(
      `${SB_URL}/rest/v1/profiles?id=eq.${uid}&select=tier,modules`,
      { headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } },
    );
    const rows = pr.ok ? await pr.json() : [];
    tier = rows?.[0]?.tier ?? "free";
    ownedModules = Array.isArray(rows?.[0]?.modules) ? rows[0].modules : [];
    if (tier === "owner") monthlyLimit = -1;            // unlimited
    else if (tier === "paid") monthlyLimit = PAID_MONTHLY;
  } catch { /* fall back to the verification-based limit */ }

  // Owner-only model override (accuracy-lab bake-offs). Ignored for everyone else.
  let effort = REASONING_EFFORT;
  if (tier === "owner") {
    const ov = typeof body?.model_override === "string" ? body.model_override : "";
    if (ov && OWNER_TEST_MODELS.has(ov)) model = ov;
    const ef = typeof body?.reasoning_effort === "string" ? body.reasoning_effort : "";
    if (ef && EFFORTS.has(ef)) effort = ef;
  }

  // ── Entitlement ──────────────────────────────────────────────────────
  // (v24.76: removed — see PAID_LAUNCH above. The free daily limit runs after ai_gate.)

  // STRICT no-email gate (v19.7b): when monthlyLimit is 0 — i.e. ANON_MONTHLY=0
  // and the caller is neither owner nor paid nor email-verified — block right
  // here, BEFORE the ai_gate RPC. This is independent of how the deployed
  // ai_gate function happens to treat a 0 limit (older versions allow it), so
  // "no AI without a confirmed email" holds no matter the DB state.
  if (monthlyLimit === 0) {
    const hasUnconfirmedEmail = !!user?.email && user?.is_anonymous !== true;
    return json({
      error: hasUnconfirmedEmail
        ? "NEXUS AI needs a verified email. Check your inbox for the confirmation link — it's free, and unlocks AI right away."
        : "NEXUS AI needs a free account with a verified email. Sign up and confirm your email to unlock it.",
      reason: hasUnconfirmedEmail ? "verify_email" : "make_account",
    }, 429);
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;

  // Per-IP monthly cap applies to the UNVERIFIED tier only; verified accounts
  // pass -1 (no IP cap). "No verified email is their problem, not ours."
  const ipMonthLimit = emailVerified ? -1 : IP_ANON_MONTHLY;

  const gateHeaders = {
    "Content-Type": "application/json",
    apikey: ANON, // MUST be the anon key so the user's Bearer token sets auth.uid()
    Authorization: `Bearer ${token}`, // run as the caller so auth.uid() is set
  };
  async function callGate(withIpMonth: boolean) {
    const b: Record<string, unknown> = {
      p_ip: ip, p_month_limit: monthlyLimit,
      p_per_min: PER_MIN, p_ip_per_min: IP_PER_MIN,
    };
    if (withIpMonth) b.p_ip_month_limit = ipMonthLimit;
    return fetch(`${SB_URL}/rest/v1/rpc/ai_gate`, { method: "POST", headers: gateHeaders, body: JSON.stringify(b) });
  }
  // Try the 5-arg gate; if migration 0005 isn't applied yet the function
  // signature won't match, so fall back to the 4-arg call (AI keeps working,
  // just without the IP cap until the migration is run).
  let gateRes = await callGate(true);
  if (!gateRes.ok) {
    const legacy = await callGate(false);
    if (legacy.ok) gateRes = legacy;
  }
  const gate = gateRes.ok ? await gateRes.json() : { allowed: false, reason: "gate_error" };
  if (!gate?.allowed) {
    let msg, reason = gate?.reason;
    if (gate?.reason === "month_limit") {
      if (emailVerified) {
        // Real cap for a verified user.
        msg = "You've reached your free AI allotment for this month. Upgrade to keep going.";
      } else if (user?.email && user?.is_anonymous !== true) {
        // Signed up but hasn't clicked the confirmation link — this is the path
        // to usage, so point them at it (not "upgrade").
        msg = ANON_MONTHLY === 0
          ? "NEXUS AI needs a verified email. Check your inbox for the confirmation link — it's free, and unlocks AI right away."
          : "You've used your free trial questions. Verify your email — check your inbox for the confirmation link — to unlock a lot more, free.";
        reason = "verify_email";
      } else {
        // Truly anonymous (never made an account).
        msg = ANON_MONTHLY === 0
          ? "NEXUS AI needs a free account with a verified email. Sign up and confirm your email to unlock it."
          : "You've used your free trial questions. Create a free account (with an email) to unlock a lot more.";
        reason = "make_account";
      }
    } else if (gate?.reason === "ip_month_limit") {
      // This network has used up the shared UNVERIFIED trial budget. The escape
      // hatch is verifying an email (which removes the IP cap entirely).
      if (user?.email && user?.is_anonymous !== true) {
        msg = "This network's free trial questions are used up. Verify your email — check your inbox for the confirmation link — to unlock your own free allotment.";
        reason = "verify_email";
      } else {
        msg = "This network's free trial questions are used up. Create a free account with an email to get your own allotment.";
        reason = "make_account";
      }
    } else if (gate?.reason?.startsWith("rate")) {
      msg = "You're going a little fast — wait a few seconds and try again.";
    } else {
      msg = "AI is temporarily unavailable. Please try again shortly.";
    }
    return json({ error: msg, reason }, 429);
  }

  // ── 4b. Free daily limit (v24.76, paid launch only) ───────────────────
  // Free accounts get FREE_DAILY AI calls and FREE_DAILY_VISION picture calls per
  // day (midnight US Central). Plus and owner accounts skip it. If migration 0014
  // isn't run yet the RPC errors and we FAIL OPEN (AI keeps working, no daily cap)
  // rather than locking every student out.
  let dayUsed: number | null = null;
  let dayLimit: number | null = null;
  if (PAID_LAUNCH && tier === "free") {
    try {
      const dr = await fetch(`${SB_URL}/rest/v1/rpc/ai_daily_gate`, {
        method: "POST",
        headers: gateHeaders,
        body: JSON.stringify({ p_day_limit: FREE_DAILY, p_vision_limit: FREE_DAILY_VISION, p_is_vision: !!hasImage }),
      });
      if (dr.ok) {
        const dg = await dr.json();
        dayUsed = typeof dg?.day === "number" ? dg.day : null;
        dayLimit = FREE_DAILY;
        if (dg && dg.allowed === false && (dg.reason === "day_limit" || dg.reason === "day_vision_limit")) {
          return json({
            error: dg.reason === "day_vision_limit"
              ? `You've used today's ${FREE_DAILY_VISION} free picture scans (Live Vision and photos). They reset at midnight Central time — or get NEXUS Plus for no daily limit.`
              : `You've used today's ${FREE_DAILY} free AI answers. They reset at midnight Central time — or get NEXUS Plus for no daily limit.`,
            reason: "day_limit",
          }, 429);
        }
      } else {
        console.error("ai_daily_gate unavailable (run migration 0014):", dr.status);
      }
    } catch (e) {
      console.error("ai_daily_gate error:", (e as Error).message);
    }
  }

  // ── 5. Input moderation (FAIL-CLOSED) ──────────────────────────────────
  // Student's words only (fall back to everything if a feature sent no user turn).
  const mod = await moderate(userText || text);
  if (!mod.ok) return json({ error: "Safety check unavailable — please try again." }, 503);
  if (mod.flagged) {
    // The caring reply is for what they JUST wrote — an earlier turn in a chat
    // shouldn't make every later answer a crisis message.
    if (mod.selfHarm) {
      const now = lastUser && lastUser !== userText ? await moderate(lastUser) : mod;
      if (now.ok && now.selfHarm) return json({ error: CARE_MSG, reason: "care" }, 400);
      if (now.ok && !now.flagged) { /* earlier turn only → answer normally (output is still moderated) */ }
      else return json({ error: "That request was blocked by NEXUS's safety filter. Try rephrasing your question.", reason: "blocked" }, 400);
    } else
    return json({ error: "That request was blocked by NEXUS's safety filter. Try rephrasing your question.", reason: "blocked" }, 400);
  }

  // ── 6. Call OpenAI (non-streaming; the client synthesizes SSE) ─────────
  // v24.58 — NO SILENT DOWNGRADE. We used to retry a rate-limited gpt-4o call on
  // gpt-4o-mini, which quietly handed students a weaker model's answer. Now a
  // rate limit gets ONE short wait + retry on the SAME model, then an honest
  // "busy" error. Reasoning models get max_completion_tokens with headroom for
  // the hidden thinking (the visible answer is still bounded by the prompt).
  const maxTok = Math.min(Number(body?.max_tokens) || 1024, MAX_OUTPUT_TOKENS);
  const dropped = new Set<string>();   // optional params the API said it doesn't take
  async function callModel(useModel: string) {
    const payload: any = { model: useModel, messages };
    if (isReasoningModel(useModel)) {
      payload.max_completion_tokens = Math.min(maxTok * 4 + 1000, 8000);
      if (!dropped.has("reasoning_effort")) payload.reasoning_effort = effort;
    } else {
      payload.max_tokens = maxTok;
      if (typeof body?.temperature === "number") payload.temperature = body.temperature;
    }
    if (body?.response_format && !dropped.has("response_format")) payload.response_format = body.response_format;
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify(payload),
    });
    return { r, d: await r.json().catch(() => ({})) };
  }
  let content = "";
  try {
    let { r, d } = await callModel(model);
    // An optional param this model rejects (e.g. a reasoning_effort value) →
    // drop just that param and try again (max twice).
    for (let i = 0; i < 2 && !r.ok && r.status === 400; i++) {
      const msg = String(d?.error?.message ?? "");
      const p = String(d?.error?.param ?? "") || ((/reasoning_effort|response_format/.exec(msg) || [""])[0]);
      if ((p !== "reasoning_effort" && p !== "response_format") || dropped.has(p)) break;
      dropped.add(p);
      ({ r, d } = await callModel(model));
    }
    if (!r.ok && /tokens per min|rate limit|TPM|429/i.test(JSON.stringify(d || {}))) {
      await new Promise((res) => setTimeout(res, 1500));
      ({ r, d } = await callModel(model));            // same model, one retry
      if (!r.ok) return json({ error: "NEXUS AI is busy right now — try again in a few seconds.", reason: "busy" }, 503);
    }
    if (!r.ok) return json({ error: d?.error?.message ?? "AI provider error." }, 502);
    content = d?.choices?.[0]?.message?.content ?? "";
    if (!content && d?.choices?.[0]?.finish_reason === "length") {
      return json({ error: "That one needed more thinking room than allowed — try asking a smaller part.", reason: "length" }, 502);
    }
  } catch {
    return json({ error: "AI request failed." }, 502);
  }

  // Output moderation: if flagged, replace with a safe message. If the check
  // itself errors we allow it through (the INPUT was already moderated), so a
  // transient moderation outage doesn't block a legitimately-generated answer.
  if (content && !body?.response_format) {
    const outMod = await moderate(content, true);
    if (outMod.ok && outMod.flagged) {
      content = "I can't help with that one. Let's keep it to schoolwork — try asking about the concept instead.";
    }
  }

  return json({ content, used: gate?.month ?? null, limit: monthlyLimit, model, dayUsed, dayLimit });
});
