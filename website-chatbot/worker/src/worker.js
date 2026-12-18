/* MWS Digital website chat — Cloudflare Worker (free plan, always on, no server to sleep).
 *
 *   GET  /       health check: which keys are set (true/false only, never the keys)
 *   POST /chat   { chatInput, history:[{r:"u"|"b", t, f?}], sessionId, page }  ->  { output }
 *   POST /lead   { name, phone, business, need, page, session_id, website }   ->  { ok, result }
 *
 * Privacy: names, phone numbers and emails never go to Gemini (free tier: Google may use prompts).
 * Numbers/emails typed in chat are hidden before the AI sees them and sent to the team as a lead.
 * The call-back form (/lead) goes straight to HubSpot + Telegram, never to the AI.
 *
 * Secrets (Cloudflare dashboard → Worker → Settings → Variables and Secrets, type "Secret"):
 *   GEMINI_API_KEY, HUBSPOT_TOKEN, TELEGRAM_BOT_TOKEN
 * Facts and rules for the bot: ../../system-prompt.md
 */
import PROMPT from "../../system-prompt.md";

const MAX_IN = 1200;          // characters in one visitor message
const MAX_HIST = 24;          // past messages sent back to Gemini (12 back-and-forths)
const MAX_HIST_CHARS = 1500;  // per past message
const AI_TIMEOUT_MS = 25000;  // per model attempt

// ---------- helpers ----------
const clean = (s, max = 300) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function hideContacts(text) {
  let t = String(text ?? "");
  const emails = t.match(/[^\s@<>()]+@[^\s@<>()]+\.[A-Za-z]{2,}/g) || [];
  const phones = (t.match(/\+?\d[\d\s().-]{8,}\d/g) || [])
    .filter((p) => { const n = p.replace(/\D/g, "").length; return n >= 10 && n <= 13; });
  for (const e of emails) t = t.split(e).join("[email hidden]");
  for (const p of phones) t = t.split(p).join("[phone number hidden]");
  return { text: t, phone: phones[0] || "", email: emails[0] || "" };
}

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin);
  const h = { Vary: "Origin", "Cache-Control": "no-store" };
  if (ok) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return { ok, h };
}

const json = (data, status, headers) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });

// ---------- Gemini ----------
async function askGemini(env, contents) {
  if (!env.GEMINI_API_KEY) return "";
  const models = String(env.GEMINI_MODELS || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const model of models) {
    let r;
    try {
      r = await fetch(`${env.GEMINI_URL || "https://generativelanguage.googleapis.com"}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: PROMPT }] },
          contents,
          generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
        }),
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      });
    } catch (e) {
      console.log("gemini", model, "network/timeout");
      continue;
    }
    if (r.ok) {
      const d = await r.json().catch(() => null);
      const text = (d?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (text) return text;
      console.log("gemini", model, "empty", d?.candidates?.[0]?.finishReason || d?.promptFeedback?.blockReason || "");
      continue;
    }
    console.log("gemini", model, r.status); // 429 = that model's free quota is used up → try the next one
  }
  return "";
}

async function chat(req, env, ctx, h) {
  const body = await req.json().catch(() => null);
  if (!body) return json({ error: "bad request" }, 400, h);
  const raw = String(body.chatInput ?? "").slice(0, MAX_IN).trim();
  if (!raw) return json({ error: "empty message" }, 400, h);
  const page = clean(body.page ?? body.metadata?.page, 120);
  const sessionId = clean(body.sessionId, 80);

  const now = hideContacts(raw);
  if (now.phone || now.email) {
    // visitor typed a number/email: pass it to the team, the AI only sees "[phone number hidden]"
    ctx.waitUntil(saveLead(env, { phone: now.phone, email: now.email, need: now.text, page, session_id: sessionId },
      "chat message").catch(() => {}));
  }

  // past messages come from the visitor's browser (no database needed). Hide contacts there too.
  const contents = [];
  const add = (role, text) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += "\n\n" + text; // Gemini wants user/model turns to alternate
    else contents.push({ role, parts: [{ text }] });
  };
  for (const m of (Array.isArray(body.history) ? body.history : []).slice(-MAX_HIST)) {
    const role = m?.r === "u" ? "user" : m?.r === "b" ? "model" : null;
    let t = role ? String(m.t ?? "").slice(0, MAX_HIST_CHARS).trim() : "";
    if (!t) continue;
    if (role === "user") t = hideContacts(t).text;
    if (role === "model" && m.f) t += "\n[[FORM]]"; // the bot already showed the call-back form
    add(role, t);
  }
  while (contents.length && contents[0].role !== "user") contents.shift();
  add("user", now.text);

  const reply = await askGemini(env, contents);
  if (!reply) return json({ error: "assistant unavailable" }, 503, h);
  return json({ output: reply }, 200, h);
}

// ---------- leads: HubSpot + Telegram ----------
function prepareLead(i, source) {
  const viaForm = source === "chat form";
  const name = clean(i.name, 80);
  let digits = clean(i.phone, 40).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = "91" + digits; // Indian number without country code
  const emailRaw = clean(i.email, 120).toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRaw) ? emailRaw : "";
  const hasPhone = digits.length >= 11 && digits.length <= 15;
  const valid = (hasPhone || email !== "") && (viaForm ? name !== "" && hasPhone : true);
  const phone = hasPhone ? "+" + digits : "";
  const business = clean(i.business, 120);
  const city = clean(i.city, 60);
  const need = clean(i.need, 400);
  const page = clean(i.page, 120);
  const today = new Date().toISOString().slice(0, 10);

  const props = {
    message: `Website chatbot (${source}) ${today}: ${need || "asked for a call back"}${page ? " | page " + page : ""}`,
  };
  if (name) { const parts = name.split(" "); props.firstname = parts.shift(); props.lastname = parts.join(" "); }
  if (phone) props.phone = phone;
  if (email) props.email = email;
  if (business) props.company = business;
  if (city) props.city = city;
  const filterGroups = [];
  if (phone) filterGroups.push({ filters: [{ propertyName: "phone", operator: "EQ", value: phone }] });
  if (email) filterGroups.push({ filters: [{ propertyName: "email", operator: "EQ", value: email }] });
  return { valid, name, phone, digits, email, business, city, need, page, source, props, filterGroups };
}

async function hubspot(env, lead) {
  if (!env.HUBSPOT_TOKEN) return { status: "not saved in HubSpot (key not set yet)" };
  const H = { Authorization: `Bearer ${env.HUBSPOT_TOKEN}`, "Content-Type": "application/json" };
  const api = "https://api.hubapi.com/crm/v3/objects/contacts";
  try {
    const s = await fetch(api + "/search", {
      method: "POST", headers: H,
      body: JSON.stringify({ filterGroups: lead.filterGroups, properties: ["firstname"], limit: 1 }),
    });
    if (!s.ok) return { status: `not saved in HubSpot (search ${s.status})` };
    const found = (await s.json()).results?.[0];
    const props = { ...lead.props };
    if (!found) {
      if (!props.firstname) props.firstname = "Website visitor";
      props.lifecyclestage = "lead";
      props.hs_lead_status = "NEW";
    }
    const r = await fetch(found ? `${api}/${found.id}` : api, {
      method: found ? "PATCH" : "POST", headers: H, body: JSON.stringify({ properties: props }),
    });
    if (!r.ok) return { status: `not saved in HubSpot (${found ? "update" : "create"} ${r.status})` };
    const d = await r.json();
    return { id: d.id, updated: !!found };
  } catch (e) {
    return { status: "not saved in HubSpot (no reply)" };
  }
}

async function telegram(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    if (!r.ok) console.log("telegram", r.status);
    return r.ok;
  } catch (e) {
    console.log("telegram", "no reply");
    return false;
  }
}

async function saveLead(env, input, source) {
  const lead = prepareLead(input, source);
  if (!lead.valid) return { ok: false, result: "Please enter your name and a full WhatsApp number (10 digits, or with country code)." };
  const hs = await hubspot(env, lead);
  const hubLine = hs.id
    ? `${hs.updated ? "🔁 updated" : "✅ new contact"} · <a href="${env.HUBSPOT_UI}/contacts/${env.HUBSPOT_PORTAL}/record/0-1/${hs.id}">open in HubSpot</a>`
    : `⚠️ ${esc(hs.status)}`;
  const text = [
    `🤖 <b>New lead from website chat</b> (${esc(source)})`,
    `👤 ${esc(lead.name || "Website visitor")}`,
    lead.phone && `📞 ${lead.phone} · <a href="https://wa.me/${lead.digits}">WhatsApp</a>`,
    lead.email && `✉️ ${esc(lead.email)}`,
    (lead.business || lead.city) && `🏢 ${esc([lead.business, lead.city].filter(Boolean).join(" · "))}`,
    lead.need && `💬 ${esc(lead.need)}`,
    lead.page && `📄 ${esc(lead.page)}`,
    `HubSpot: ${hubLine}`,
  ].filter(Boolean).join("\n");
  const sent = await telegram(env, text);
  // saved somewhere the team will see it = success for the visitor
  return hs.id || sent ? { ok: true, result: "saved" } : { ok: false, result: "Couldn't send just now." };
}

async function lead(req, env, h) {
  const b = await req.json().catch(() => null);
  if (!b) return json({ ok: false, result: "bad request" }, 400, h);
  if (clean(b.website, 50) !== "") return json({ ok: true, result: "saved" }, 200, h); // hidden honeypot field: a bot
  const res = await saveLead(env, b, "chat form");
  return json(res, 200, h);
}

// ---------- router ----------
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const { ok, h } = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: h });
    if (req.method === "GET" && url.pathname === "/") {
      return json({
        ok: true, service: "mws-chat",
        ai: !!env.GEMINI_API_KEY, hubspot: !!env.HUBSPOT_TOKEN, telegram: !!env.TELEGRAM_BOT_TOKEN,
        models: String(env.GEMINI_MODELS || "").split(",").filter(Boolean).length,
      }, 200, h);
    }
    if (req.method !== "POST") return json({ error: "not found" }, 404, h);
    if (!ok) return json({ error: "origin not allowed" }, 403, h);
    if (url.pathname === "/chat") return chat(req, env, ctx, h);
    if (url.pathname === "/lead") return lead(req, env, h);
    return json({ error: "not found" }, 404, h);
  },
};
