# AI Agents & Automation Portfolio

**n8n · Google Gemini · Cloudflare Workers · Postgres · HubSpot · Telegram**

Workflows and code I built for [MWS Digital](https://mwsdigital.in), my AI agents, automation and marketing agency in Noida, India. It has 16 n8n workflows and a website chatbot that runs in production.

## Video walkthrough
[![MWS Agency OS: 4-minute walkthrough on Loom](media/agency-os-loom-walkthrough.jpg)](https://www.loom.com/share/29c0c064603a48d3a3f5b4cd300f3cbf)

**Agency OS in 4 minutes:** all 7 workflows (93 nodes), what each one does and how they hand work to each other. [Watch on Loom](https://www.loom.com/share/29c0c064603a48d3a3f5b4cd300f3cbf)

> **Security note:** all API keys, passwords, tokens, chat IDs, private emails and phone numbers are removed. Credentials in the workflows are empty references: after import you connect your own. Placeholders look like `YOUR_TELEGRAM_CHAT_ID`, `owner@example.com` and `+91 XXXXX XXXXX`.

## Projects

| Project | What it does | Stack |
|---|---|---|
| [**Website AI Chatbot**](website-chatbot/) | Live on [mwsdigital.in](https://mwsdigital.in). Answers questions about services and pricing in English, Hindi or Hinglish. Call-back leads go to HubSpot and the team gets a Telegram alert. Names and numbers never reach the AI. | Cloudflare Workers, Gemini API, HubSpot CRM API, Telegram Bot API, vanilla JS widget |
| [**AI Services**](ai-services/) (7 workflows) | Six multi-client AI systems that the agency sells: lead responder, review & reputation, weekly content engine, website + Instagram DM chatbot, AI-search visibility audit, monthly report. | n8n, Gemini agents, Postgres (Supabase), Gmail, Telegram, Meta Graph API |
| [**Agency OS**](agency-os/) (7 workflows · [▶ video](https://www.loom.com/share/29c0c064603a48d3a3f5b4cd300f3cbf)) | How the agency runs itself: AI client onboarding, task engine, content QA with client sign-off, weekly client reports, lead scoring and nurture, an AI account manager for the inbox. | n8n, Gemini agents with tools and memory, Postgres, Gmail send-and-wait, Telegram |

## What these workflows demonstrate
- **AI agents done properly:** structured output parsers (JSON), tools (a Postgres tool the agent can query), and per-conversation memory.
- **Human in the loop:** the client approves content with Gmail *send and wait*. The email agent replies on its own only to routine, low-risk messages. Everything else becomes a draft and a Telegram escalation.
- **Multi-client design:** one n8n instance serves many businesses. Every row carries a `client_slug`, and each client's brand voice, FAQ and contact details come from the database.
- **Privacy by design:** the chatbot masks phone numbers and emails before the LLM sees them, and the lead form skips the LLM completely.
- **Free tier first:** Gemini free API with a model fallback chain on quota errors (HTTP 429), Cloudflare Workers free plan, Supabase free Postgres. Nothing here needs a paid plan to run.
- **Reliability:**
  - a global error workflow that alerts on Telegram
  - CORS allow-list
  - a honeypot field against spam bots
  - a fallback to WhatsApp or booking when the AI is down

## Repo structure
```
ai-services/        7 n8n workflows + README  (run 00-setup-database first)
agency-os/          7 n8n workflows + README
website-chatbot/
  worker/           Cloudflare Worker (live backend)
  widget/           chat widget for any website (JS + CSS)
  n8n-version/      the same bot as 2 n8n workflows
  system-prompt.md  the bot's knowledge and rules
```

## Using the n8n workflows
1. In n8n: **Workflows → Import from File**, then pick a JSON file.
2. Open every node that shows a credential warning and connect your own account: Gmail OAuth2, Google Gemini API, Postgres, Telegram, or HubSpot (HTTP header auth).
3. Replace the placeholders: Telegram chat ID, emails, phone numbers, HubSpot portal ID.
4. Workflows import **inactive**. Test with the built-in forms, then activate.

Built on self-hosted n8n (Docker) with the Gemini free API.

## About
**Sourav Pundir**, founder of MWS Digital: AI agents, automation and marketing for growing businesses.
Website: [mwsdigital.in](https://mwsdigital.in)
