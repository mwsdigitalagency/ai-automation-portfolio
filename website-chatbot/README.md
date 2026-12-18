# Website AI Chatbot (Cloudflare Worker + Gemini)

**Live on [mwsdigital.in](https://mwsdigital.in) since December 2026:** click "Ask MWS AI" at the bottom right.

Visitors ask about services, pricing or how AI could help their business. The bot answers from a fixed knowledge base (`system-prompt.md`) in English, Hindi or Hinglish. When a visitor wants a call back, it shows a short form. The lead goes straight to HubSpot, and the team gets a Telegram alert with a one-tap WhatsApp link.

```
Widget ──POST /chat──► Worker ──► mask phones/emails ──► Gemini (prompt + last 24 messages) ──► reply
                                  └─ contact found? ──► HubSpot + Telegram   (never sent to Gemini)
Call-back form ──POST /lead──► Worker ──► HubSpot (search by phone/email → create or update) ──► Telegram
```

## Design decisions
- **Always on, zero cost:** it runs on the Cloudflare Workers free plan (100k requests/day), so there is no server to sleep or pay for.
- **Privacy:** the Gemini free tier may use prompts to improve Google's products. So names, phone numbers and emails are masked with regex before any AI call, and the call-back form never touches the AI.
- **No database:** conversation history lives in the visitor's browser (sessionStorage) and is sent with each message, capped at 24 messages. Chats are not stored on the server.
- **Model fallback:** if one Gemini model returns 429 (free quota used up) or an error, the Worker tries the next model in `GEMINI_MODELS`.
- **Graceful failure:** if the AI is unavailable, the widget offers WhatsApp and the booking link instead.
- **Abuse protection:**
  - a CORS allow-list (`ALLOWED_ORIGINS`), so other sites get a 403
  - a hidden honeypot field on the form
  - input length limits
  - logs keep only status codes, never chat text
- **The bot's own UX signal:** the model ends a message with `[[FORM]]` when the widget should show the call-back form.

## Files
| Path | What it is |
|---|---|
| `worker/src/worker.js` | The Worker: `GET /` health check, `POST /chat`, `POST /lead` |
| `worker/wrangler.toml` | Config: allowed origins, model list, Telegram chat ID, HubSpot portal (placeholders) |
| `system-prompt.md` | The bot's knowledge and rules: services, pricing wording, what it must not claim, when to show the form |
| `widget/mws-chat.js`, `widget/mws-chat.css` | A dependency-free chat widget. Add one `<script>` tag to any page |
| `n8n-version/` | The same bot built on n8n (Chat Trigger + AI Agent + memory, plus a lead sub-workflow), used before moving to Workers. After import, re-select the *Save Lead* workflow in the *Send to Save Lead* node |

## Deploy your own
1. `cd worker`, then `npx wrangler@4 login` and `npx wrangler@4 deploy`.
2. In the Cloudflare dashboard, open the Worker, then **Settings → Variables and Secrets**, and add these as **Secret**: `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `HUBSPOT_TOKEN` (a HubSpot service key with contacts read + write).
3. Set `ALLOWED_ORIGINS`, `TELEGRAM_CHAT_ID` and `HUBSPOT_PORTAL` in `wrangler.toml`, then set `ENDPOINT` in `widget/mws-chat.js` to your Worker URL.
4. Add `<script src="/assets/chat/mws-chat.js" defer></script>` to your pages.
5. Check `https://<worker>.workers.dev/`: it should return `{"ai":true,"hubspot":true,"telegram":true}`.
