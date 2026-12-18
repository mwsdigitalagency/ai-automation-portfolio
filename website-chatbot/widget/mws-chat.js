/* MWS Digital website chat: AI assistant (Cloudflare Worker + Gemini) with WhatsApp / booking fallback.
   Backend: ../worker (Cloudflare Worker, live) or ../n8n-version (same bot on n8n).
   ENDPOINT empty = no AI yet: the panel only offers WhatsApp and the booking link.
   ENDPOINT = Worker base URL ("https://mws-chat.<name>.workers.dev"), or an n8n chat URL ending in /webhook/<id>/chat. */
(function () {
  "use strict";
  var ENDPOINT = "https://mws-chat.YOUR-SUBDOMAIN.workers.dev"; // your Cloudflare Worker URL (see ../worker). "" = AI off, contact buttons only
  var WA = "https://wa.me/91XXXXXXXXXX?text=" + encodeURIComponent("Hi MWS Digital, I want to know about AI automation for my business");
  var BOOK = "https://mwsdigital.setmore.com/book";
  var TIMEOUT_MS = 60000, SLOW_MS = 9000, MAX_LEN = 600, KEEP = 40, HISTORY = 24;

  if (window.__mwsChat) return;
  window.__mwsChat = true;

  var store = {
    get: function (s, k) { try { return window[s].getItem(k); } catch (e) { return null; } },
    set: function (s, k, v) { try { window[s].setItem(k, v); } catch (e) {} }
  };
  var url = store.get("localStorage", "mwsChatUrl") || ENDPOINT; // local testing override
  var ai = /^https?:\/\//.test(url);
  // n8n backup: chat URL /webhook/<id>/chat, form /webhook/mws-site-lead (n8n keeps the memory).
  // Worker: <base>/chat and <base>/lead, and the browser sends the recent messages along (no database).
  var N8N_RE = /\/webhook\/[^/]+\/chat\/?$/;
  var isN8n = ai && N8N_RE.test(url);
  var base = url.replace(/\/+$/, "");
  var CHAT = !ai ? "" : isN8n ? url : base + "/chat";
  // call-back form goes straight to the team (HubSpot + Telegram), never through the AI
  var LEAD = !ai ? "" : isN8n ? url.replace(N8N_RE, "/webhook/mws-site-lead") : base + "/lead";
  var FORM_TAG = /\s*\[\[FORM\]\]\s*/g;

  function track(name, params) { try { if (window.gtag) window.gtag("event", name, params || {}); } catch (e) {} }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  var sid = store.get("localStorage", "mwsChatSid");
  if (!sid) { sid = uid(); store.set("localStorage", "mwsChatSid", sid); }
  var log = [];
  try { log = JSON.parse(store.get("sessionStorage", "mwsChatLog") || "[]") || []; } catch (e) { log = []; }

  // cine pages already have their own WhatsApp button and mobile bar: without the AI there is nothing to add
  var cine = !!document.querySelector(".wa-fab, .mbar");
  if (!ai && cine) return;

  // ---------- styles ----------
  var me = document.currentScript || document.querySelector('script[src*="/assets/chat/mws-chat.js"]');
  var ver = me && me.src.indexOf("?") > -1 ? me.src.slice(me.src.indexOf("?")) : "";
  var css = document.createElement("link");
  css.rel = "stylesheet"; css.href = "/assets/chat/mws-chat.css" + ver;
  document.head.appendChild(css);
  if (cine) document.documentElement.classList.add("mwsc-cine");
  var old = document.querySelector(".fab"); // old v2 contact panel, if a page still has it
  if (old) old.parentNode.removeChild(old);

  // ---------- markup ----------
  var I = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.6 11.6 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>'
  };
  var root = document.createElement("div");
  root.className = "mwsc";
  root.innerHTML =
    '<div class="mwsc-panel" id="mwsc-panel" role="dialog" aria-modal="false" aria-label="Chat with MWS Digital">' +
      '<div class="mwsc-head"><img src="/assets/img/mark-light.png" alt="" width="36" height="36">' +
        '<div><b>MWS Assistant</b><small>' + (ai ? "AI · replies in seconds" : "Usually replies within the hour") + '</small></div>' +
        '<button class="mwsc-x" type="button" aria-label="Close chat">×</button></div>' +
      '<div class="mwsc-log" role="log" aria-live="polite" aria-relevant="additions"></div>' +
      (ai
        ? '<div class="mwsc-foot"><form class="mwsc-form"><label class="sr-only" for="mwsc-in" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Your message</label>' +
            '<textarea id="mwsc-in" rows="1" maxlength="' + MAX_LEN + '" placeholder="Ask about services, pricing, AI…" autocomplete="off"></textarea>' +
            '<button class="mwsc-send" type="submit" aria-label="Send message">' + I.send + '</button></form>' +
            '<p class="mwsc-note">AI assistant, it can make mistakes. Please don\'t share passwords or payment details. <a href="/privacy-policy/">Privacy</a> · <a href="' + WA + '" target="_blank" rel="noopener">WhatsApp a person</a></p></div>'
        : '') +
    '</div>' +
    '<button class="mwsc-launch" type="button" aria-expanded="false" aria-controls="mwsc-panel"><span class="mwsc-dot">' + I.chat + '</span><span class="mwsc-lbl">' + (ai ? "Ask MWS AI" : "Chat with us") + '</span></button>';
  document.body.appendChild(root);

  var panel = root.querySelector(".mwsc-panel"), btn = root.querySelector(".mwsc-launch"),
      box = root.querySelector(".mwsc-log"), form = root.querySelector(".mwsc-form"),
      input = root.querySelector("textarea"), sendBtn = root.querySelector(".mwsc-send");

  // ---------- text rendering (escape first, then a tiny safe markdown) ----------
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function link(u, label) {
    var ext = !/^https:\/\/(www\.)?mwsdigital\.in(\/|$)/.test(u);
    if (!label) {
      label = u.replace(/^https?:\/\/(www\.)?/, "").replace(/\?.*$/, "");
      if (label.length > 42) label = label.slice(0, 40) + "…";
    }
    return '<a href="' + u + '"' + (ext ? ' target="_blank" rel="noopener"' : "") + ">" + label + "</a>";
  }
  function inline(s) {
    var keep = [];
    s = s.replace(/\[([^\]]{1,80})\]\((https?:\/\/[^)\s]+)\)/g, function (m, label, u) {
      keep.push(link(u, label)); return "\u0000" + (keep.length - 1) + "\u0000";
    });
    s = s.replace(/(https?:\/\/[^\s<\u0000]+[^\s<.,;:!?)\]'"\u0000])/g, function (u) { return link(u); });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    return s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return keep[+i]; });
  }
  function md(text) {
    var out = [], list = null;
    esc(text).split(/\n/).forEach(function (line) {
      var t = line.trim(), m = t.match(/^[-*•]\s+(.*)/) || t.match(/^\d+[.)]\s+(.*)/);
      if (m) { if (!list) { list = []; } list.push("<li>" + inline(m[1]) + "</li>"); return; }
      if (list) { out.push("<ul>" + list.join("") + "</ul>"); list = null; }
      if (t) out.push("<p>" + inline(t) + "</p>");
    });
    if (list) out.push("<ul>" + list.join("") + "</ul>");
    return out.join("");
  }

  function bubble(role, text, extraHtml) {
    var d = document.createElement("div");
    d.className = "mwsc-msg " + (role === "u" ? "mwsc-user" : "mwsc-bot");
    if (role === "u") d.textContent = text; else d.innerHTML = md(text) + (extraHtml || "");
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
    return d;
  }
  function actions() {
    return '<div class="mwsc-acts"><a class="mwsc-btn mwsc-btn-wa" href="' + WA + '" target="_blank" rel="noopener">' + I.wa + 'WhatsApp us</a>' +
      '<a class="mwsc-btn mwsc-btn-call" href="' + BOOK + '" target="_blank" rel="noopener">' + I.cal + 'Book a free call</a></div>';
  }
  // f: this reply showed the call-back form · h: hidden note for the assistant, not shown as a bubble
  function remember(r, t, extra) {
    var m = { r: r, t: t };
    if (extra) for (var k in extra) m[k] = extra[k];
    log.push(m);
    if (log.length > KEEP) log = log.slice(-KEEP);
    store.set("sessionStorage", "mwsChatLog", JSON.stringify(log));
  }

  var GREET = ai
    ? "Hi! I'm the MWS Digital assistant 🙂 Ask me anything about our AI agents, automation or marketing, or what it would cost for your business."
    : "Hi! Message the MWS Digital team on WhatsApp, or book a free 30-minute call on Google Meet. We usually reply within the hour during working hours.";
  var CHIPS = [
    ["How much does it cost?", "How much does it cost?"],
    ["What can AI do for my business?", "What can an AI agent do for my business?"],
    ["Hinglish mein baat karein?", "Kya aap Hinglish mein baat kar sakte ho?"]
  ];

  function renderStart() {
    bubble("b", GREET, ai ? "" : actions());
    if (ai && !log.length) {
      var c = document.createElement("div");
      c.className = "mwsc-chips";
      CHIPS.forEach(function (x) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "mwsc-chip"; b.textContent = x[0];
        b.addEventListener("click", function () { c.parentNode && c.parentNode.removeChild(c); send(x[1]); });
        c.appendChild(b);
      });
      var a = document.createElement("a");
      a.className = "mwsc-chip"; a.href = BOOK; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Book a free call";
      c.appendChild(a);
      box.appendChild(c);
    }
    log.forEach(function (m) { if (!m.h) bubble(m.r, m.t); });
  }

  // ---------- call-back form (shown when the assistant ends a reply with [[FORM]]) ----------
  function leadSent() { return store.get("sessionStorage", "mwsChatLead") === "1"; }
  function needText() {
    return log.filter(function (m) { return m.r === "u" && !m.h; }).slice(-3).map(function (m) { return m.t; }).join(" | ").slice(0, 400);
  }
  function showLeadForm() {
    if (!LEAD || leadSent() || box.querySelector(".mwsc-lead")) return;
    var f = document.createElement("form");
    f.className = "mwsc-lead"; f.noValidate = true;
    f.innerHTML =
      '<p class="mwsc-lead-t">Get a call back from the team</p>' +
      '<label>Your name<input name="name" required maxlength="80" autocomplete="name"></label>' +
      '<label>WhatsApp number<input name="phone" required maxlength="20" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile number"></label>' +
      '<label>Business name <small>(optional)</small><input name="business" maxlength="120" autocomplete="organization"></label>' +
      '<input class="mwsc-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<p class="mwsc-lead-err" role="alert" hidden></p>' +
      '<button class="mwsc-btn mwsc-btn-call" type="submit">Send to the team</button>' +
      '<p class="mwsc-lead-n">This goes straight to our team, not to the AI. We\'ll contact you on WhatsApp or phone about your enquiry. <a href="/privacy-policy/">Privacy</a></p>';
    box.appendChild(f);
    box.scrollTop = box.scrollHeight;
    var err = f.querySelector(".mwsc-lead-err"), sub = f.querySelector("button[type=submit]");
    var inName = f.querySelector('[name="name"]'), inPhone = f.querySelector('[name="phone"]'),
        inBiz = f.querySelector('[name="business"]'), inHp = f.querySelector('[name="website"]');
    function fail(msg) { err.textContent = msg; err.hidden = false; }
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = inName.value.trim(), phone = inPhone.value.trim(), digits = phone.replace(/\D/g, "");
      if (!name) { fail("Please enter your name."); inName.focus(); return; }
      if (digits.length < 10 || digits.length > 13) { fail("Please enter a full WhatsApp number (10 digits)."); inPhone.focus(); return; }
      err.hidden = true; sub.disabled = true; sub.textContent = "Sending…";
      fetch(LEAD, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name, phone: phone, business: inBiz.value.trim(), need: needText(),
          page: location.pathname, session_id: sid, website: inHp.value })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok) throw new Error((d && d.result) || "not saved");
          store.set("sessionStorage", "mwsChatLead", "1");
          f.parentNode && f.parentNode.removeChild(f);
          var first = name.split(" ")[0];
          var msg = "Thanks, " + first + "! Your details are with the team, and they'll message you on WhatsApp within working hours (Mon–Sat, 10 am–7 pm). Want to pick a call slot now? " + BOOK;
          bubble("b", msg); remember("b", msg);
          track("generate_lead", { form_page: location.pathname, method: "chat", currency: "INR", value: 1 });
          try { if (window.fbq) window.fbq("track", "Lead", { content_category: location.pathname, currency: "INR", value: 1 }); } catch (x) {}
          note("(I sent my name and WhatsApp number through the call-back form.)");
        })
        .catch(function (x) {
          sub.disabled = false; sub.textContent = "Send to the team";
          fail(/name|number/i.test(x && x.message) ? x.message : "Couldn't send just now. Please try again, or WhatsApp us at +91 XXXXX XXXXX.");
        });
    });
    // focus the name field on desktop only: on phones it would pop the keyboard over the reply
    if (window.matchMedia && matchMedia("(pointer: fine)").matches) {
      setTimeout(function () { try { inName.focus({ preventScroll: true }); } catch (x) {} }, 50);
    }
  }
  // tell the assistant (memory only, nothing shown) so it does not ask again
  function note(text) {
    if (!isN8n) { remember("u", text, { h: 1 }); return; } // Worker: goes along with the next message
    try {
      fetch(CHAT, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sendMessage", sessionId: sid, chatInput: text, metadata: { page: location.pathname } }) }).catch(function () {});
    } catch (x) {}
  }

  // ---------- open / close ----------
  var started = false;
  function open() {
    if (!started) { renderStart(); started = true; }
    root.classList.add("open"); btn.setAttribute("aria-expanded", "true");
    hideTeaser(true);
    box.scrollTop = box.scrollHeight;
    (input || root.querySelector(".mwsc-x")).focus();
    track("chat_open", { mode: ai ? "ai" : "contact" });
  }
  function close() { root.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); btn.focus(); }
  btn.addEventListener("click", function () { root.classList.contains("open") ? close() : open(); });
  root.querySelector(".mwsc-x").addEventListener("click", close);
  root.addEventListener("keydown", function (e) { if (e.key === "Escape" && root.classList.contains("open")) close(); });
  box.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a");
    if (a) track("chat_link", { to: /wa\.me/.test(a.href) ? "whatsapp" : /setmore/.test(a.href) ? "booking" : "page" });
  });

  // ---------- one gentle hint per session (AI mode only) ----------
  var teaser = null;
  function hideTeaser(forever) {
    if (teaser) { teaser.parentNode && teaser.parentNode.removeChild(teaser); teaser = null; }
    if (forever) store.set("sessionStorage", "mwsChatHint", "1");
  }
  if (ai && !store.get("sessionStorage", "mwsChatHint")) {
    setTimeout(function () {
      if (root.classList.contains("open") || store.get("sessionStorage", "mwsChatHint")) return;
      teaser = document.createElement("div");
      teaser.className = "mwsc-teaser";
      teaser.innerHTML = "<b>Questions about pricing or AI?</b> Ask me, I reply in seconds." +
        '<button class="mwsc-teaser-x" type="button" aria-label="Dismiss">×</button>';
      teaser.addEventListener("click", function (e) {
        if (e.target.closest(".mwsc-teaser-x")) { e.stopPropagation(); hideTeaser(true); return; }
        open();
      });
      root.insertBefore(teaser, btn);
      store.set("sessionStorage", "mwsChatHint", "1");
    }, 25000);
  }

  // ---------- sending ----------
  var busy = false;
  function setBusy(b) { busy = b; if (sendBtn) sendBtn.disabled = b; }
  function send(text) {
    text = String(text || "").trim().slice(0, MAX_LEN);
    if (!text || busy || !ai) return;
    var history = log.slice(-HISTORY).map(function (m) { return { r: m.r, t: m.t, f: m.f ? 1 : 0 }; });
    bubble("u", text); remember("u", text);
    setBusy(true);
    var typing = document.createElement("div");
    typing.className = "mwsc-msg mwsc-bot mwsc-typing";
    typing.setAttribute("aria-label", "Assistant is typing");
    typing.innerHTML = "<i></i><i></i><i></i>";
    box.appendChild(typing); box.scrollTop = box.scrollHeight;
    var slow = setTimeout(function () {
      var w = document.createElement("div");
      w.className = "mwsc-wait"; w.textContent = "Still thinking, a few more seconds…";
      box.insertBefore(w, typing); box.scrollTop = box.scrollHeight; typing._w = w;
    }, SLOW_MS);
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);
    function done() {
      clearTimeout(slow); clearTimeout(timer);
      if (typing._w && typing._w.parentNode) typing._w.parentNode.removeChild(typing._w);
      if (typing.parentNode) typing.parentNode.removeChild(typing);
      setBusy(false);
    }
    fetch(CHAT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sendMessage", sessionId: sid, chatInput: text, page: location.pathname,
        metadata: { page: location.pathname }, history: isN8n ? undefined : history }),
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var reply = data && (data.output || data.text || (data[0] && (data[0].output || data[0].text)));
        if (!reply) throw new Error("empty");
        var wantsForm = /\[\[FORM\]\]/.test(reply);
        reply = String(reply).replace(FORM_TAG, "\n").trim();
        done(); bubble("b", reply); remember("b", reply, wantsForm ? { f: 1 } : null);
        if (wantsForm) showLeadForm();
        track("chat_message", { page: location.pathname });
      })
      .catch(function () {
        done();
        bubble("b", "Sorry, I couldn't reply just now. Please message the team on WhatsApp or book a free call, we usually reply within the hour.", actions());
        track("chat_error", {});
      });
  }
  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = input.value; input.value = ""; input.style.height = "";
      send(t); input.focus();
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true })); }
    });
    input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 110) + "px"; });
  }
})();
