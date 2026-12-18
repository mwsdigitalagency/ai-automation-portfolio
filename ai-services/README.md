# AI Services: six multi-client AI systems

These are the "6 AI systems" that MWS Digital offers to local businesses such as salons, clinics, gyms, coaching institutes and real estate. One n8n instance serves every client. Each request carries a `client` slug, and the workflow loads that client's brand, voice, FAQ and contact details from `svc_clients`.

| File | What it does | Trigger |
|---|---|---|
| `00-setup-database.json` | Creates the 8 `svc_*` tables (clients, leads, reviews, review requests, content, chat logs, SEO audits, reports) and one demo client row. **Run once.** | Manual |
| `01-ai-lead-responder.json` | Gemini qualifies every new lead: a 0–100 score, hot/warm/cold, and intent. It writes a personal reply, emails the lead within a minute, and sends the owner a Telegram alert with a one-tap WhatsApp link. AI follow-ups go out every 2 days, at most 3. | Webhook `POST /webhook/ai/lead`, demo form, daily 11 AM |
| `02-ai-review-reputation.json` | **A)** After each job it sends the customer a personal thank-you with the Google review link (it asks every customer, with no review gating). **B)** For new reviews it drafts an on-brand reply, and flags 1–3★ reviews as urgent with a recovery step. **C)** It sends a weekly reputation summary. | Forms, webhooks, Monday 10 AM |
| `03-ai-content-engine.json` | Plans 7 pieces of content a week per client: reels, carousels, posts and stories, each with hook, scene-by-scene script, caption, hashtags and CTA, in the client's voice. It saves them as drafts and emails a content calendar. | Monday 8 AM or on-demand form |
| `04-ai-chatbot-website-instagram.json` | One AI agent for the website chat and Instagram DMs. It answers only from the client's FAQ, remembers the conversation, saves leads through a database **tool**, and hands off to WhatsApp. Every chat is logged. | n8n Chat Trigger, Meta webhook |
| `05-ai-search-visibility-audit.json` | Checks whether a website is ready to be found and quoted by ChatGPT, Gemini, Perplexity and Google AI Overviews. It reads title and meta, schema, NAP, FAQs, `robots.txt` rules for AI crawlers and `llms.txt`. It scores the site 0–100 and **writes the fixes**: 5 FAQs, LocalBusiness JSON-LD and an `llms.txt` draft. It also works as a lead magnet. | Public form or webhook |
| `06-automated-monthly-report.json` | One SQL roll-up of last month's numbers per client: leads, response time, chats, reviews, content and AI-search score. An AI analyst writes an honest summary, which becomes a branded HTML report emailed to the client and archived. | 1st of month 10 AM or form |

**Credentials needed:**
- Postgres (Supabase free works)
- Google Gemini API
- Gmail OAuth2
- Telegram bot
- Meta page token, only for Instagram DMs

**Before activating:** run `00-setup-database`, then edit the demo client row (`svc_clients`) with your business details and Telegram chat ID.
