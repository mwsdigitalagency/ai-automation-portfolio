# Agency OS: running an agency on n8n + AI agents

These are internal operations workflows for a marketing agency. The workflows call each other through webhooks, and you can route their failures to `00-global-error-handler`.

**Video walkthrough (4 min):** [watch on Loom](https://www.loom.com/share/29c0c064603a48d3a3f5b4cd300f3cbf). It goes through every workflow on the n8n canvas.

| File | What it does | Trigger |
|---|---|---|
| `00-global-error-handler.json` | Sends a Telegram alert when any workflow fails. Set it as the *Error workflow* in each workflow's settings. | Error Trigger |
| `01-ai-client-onboarding.json` | A new client fills in the intake form. An AI strategist builds a brand brief, KPIs and a 30-day launch plan as structured JSON. The workflow then saves the client, creates tasks through the Task Engine, sends an AI-written welcome email and alerts the team. | Public form |
| `02-automated-task-engine.json` | A small task micro-service. It merges SOP templates with AI-generated tasks, removes duplicates, and assigns role, priority and due date. It also creates recurring monthly deliverables and sends a daily overdue / due-today digest. | Webhook `POST /webhook/mws-create-tasks`, monthly, daily |
| `03-ai-content-approval.json` | **Stage 1:** an AI brand QA agent scores a draft 0–10 against the client's voice and rewrites the caption. **Stage 2:** a score below 7 goes back to the team as a rework task. **Stage 3:** the client approves or asks for changes through Gmail *send and wait*, and the workflow pauses until they answer. **Stage 4:** the status is updated and tasks are created. | Form |
| `04-ai-weekly-client-reporting.json` | A SQL view collects each client's week. An AI analyst writes the summary, wins, risks and next-week focus. The result is a branded HTML report emailed to each client, plus a summary for the CEO on Telegram. | Monday 9 AM |
| `05-ai-lead-management-nurture.json` | An AI SDR agent scores leads BANT-style (0–100) and drafts a personal reply. Hot leads trigger an instant Telegram alert and an email within 60 seconds. Warm leads get AI follow-ups every 3 days, at most 3. Cold leads are only logged. | Webhook `POST /webhook/mws-new-lead`, daily 11 AM |
| `06-ai-client-communication-agent.json` | An AI account manager for the agency inbox, with a Postgres **tool** (live task and content status) and memory for each thread. It classifies intent, sentiment and urgency. It auto-replies only to routine, low-risk emails; anything else becomes a Gmail draft and a Telegram escalation (human in the loop). Emails from unknown senders are forwarded to the lead workflow. | Gmail trigger (every 5 min) |

**Credentials needed:**
- Postgres
- Google Gemini API
- Gmail OAuth2
- Telegram bot

**Database:** the workflows use the tables `clients`, `tasks`, `content`, `leads`, `communications`, `reports` and the view `v_client_weekly_kpis` (Postgres on Supabase). The schema is not part of this repo. Each table's columns can be read from the SQL in the Postgres nodes.
