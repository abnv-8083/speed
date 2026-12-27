# Speed@Net WhatsApp Business Automation Setup & API Reference

## 1. Environment Variables
Add the following variables to `d:\SpeedNet\.env` (never commit real secrets to source control):
7
```env
# Meta WhatsApp Business Cloud API
META_APP_ID=<Meta Developer App ID>
META_APP_SECRET=<Meta App Secret for HMAC-SHA256 webhook verification>
META_GRAPH_VERSION=v21.0
WHATSAPP_ACCESS_TOKEN=<System User Permanent Graph API Access Token>
WHATSAPP_PHONE_NUMBER_ID=<WhatsApp Business Phone Number ID>
WHATSAPP_BUSINESS_ACCOUNT_ID=<WABA ID for fetching approved templates>
WHATSAPP_WEBHOOK_VERIFY_TOKEN=<Random secret string entered in Meta Webhook Verify Token>
WHATSAPP_COEXISTENCE_ENABLED=true
WHATSAPP_DEFAULT_COUNTRY_CODE=91
WHATSAPP_RATE_LIMIT_PER_MIN=60

# Public URLs & Token Signing
PUBLIC_BACKEND_URL=https://your-backend-domain.com
PUBLIC_FRONTEND_URL=https://your-frontend-domain.com
INVOICE_SIGNING_SECRET=<Random secret string>

# Optional Redis Queue (BullMQ). If omitted, MongoDB retry worker runs automatically.
REDIS_URL=

# Optional AI Assistant (Phase 6)
WHATSAPP_AI_PROVIDER=gemini
GEMINI_API_KEY=
OPENAI_API_KEY=
WHATSAPP_AI_MODEL=
```

## 2. Meta Developer App & Coexistence Setup
1. Create or open your App in the **Meta for Developers** portal and add the **WhatsApp** product.
2. Generate a permanent **System User Access Token** (`whatsapp_business_messaging`, `whatsapp_business_management`).
3. Configure the **Webhook** in Meta App Dashboard:
   - **Callback URL**: `https://<PUBLIC_BACKEND_URL>/api/whatsapp/webhook`
   - **Verify Token**: Must match `WHATSAPP_WEBHOOK_VERIFY_TOKEN` in `.env`
   - Subscribe to fields: `messages`, `message_template_status_update`, and `smb_message_echoes` (when using WhatsApp Business App + Cloud API Coexistence on an eligible existing business number).
4. In Speed@Net CRM, open **WhatsApp Manager → Setup & Logs** and click **Test Meta API** to verify live connectivity.

## 3. Meta Messaging Policy Enforcement
- **24-Hour Customer Service Window**: Free-form text and media replies are permitted only within 24 hours of the customer's last inbound message. Once expired, the Live Inbox and automated billing/status services enforce sending an **approved Meta template**.
- **Opt-Out Handling**: Customers sending `STOP` / `UNSUBSCRIBE` are flagged `opt_out: true`, blocking outbound automated/staff messages until re-opted in (`START`).
- **Webhook Security**: Every `POST /api/whatsapp/webhook` request validates `X-Hub-Signature-256` against raw request bytes (`req.rawBody`) using `META_APP_SECRET` and deduplicates event IDs in `WhatsAppWebhookEvent`.

## 4. API Endpoints Reference

### Public Webhooks & Tokenized Receipt
- `GET /api/whatsapp/webhook` — Meta webhook verification challenge
- `POST /api/whatsapp/webhook` — Signed Meta inbound message, status & coexistence echo webhook
- `GET /api/invoices/public/:token` — Public tokenized invoice receipt view (non-sensitive fields only)

### Authenticated CRM WhatsApp Endpoints (`/api/whatsapp/*`)
- `GET /overview` — Dashboard KPIs, 7-day volume, delivery/read stats
- `GET /status` · `GET /settings` · `PATCH /settings` · `POST /verify-connection`
- `GET /webhook-events` · `GET /audit-logs`
- `GET /conversations` · `POST /conversations/start` · `GET /conversations/:id`
- `GET /conversations/:id/messages` · `POST /conversations/:id/messages` · `POST /conversations/:id/read`
- `PATCH /conversations/:id/assign` · `PATCH /conversations/:id/status` · `PATCH /conversations/:id/labels` · `PATCH /conversations/:id/ai-toggle`
- `POST /conversations/:id/notes` · `DELETE /conversations/:id/notes/:noteId`
- `PATCH /contacts/:id/opt-out` · `GET /media/:messageId` (protected binary/redirect proxy)
- `GET /templates/meta` · `GET /message-templates` · `PATCH /message-templates/:id`
- `GET /catalogue` · `POST /catalogue/seed` · `POST /catalogue` · `PATCH /catalogue/:id` · `DELETE /catalogue/:id`
- `GET /automations` · `POST /automations` · `PATCH /automations/:id` · `DELETE /automations/:id` · `GET /automations/executions`

### Integrated CRM Endpoints
- `POST /api/invoices/:id/verify-payment` — Verifies payment & triggers WhatsApp confirmation
- `POST /api/invoices/:id/send-whatsapp` — Sends/resends invoice or payment WhatsApp message
- `PATCH /api/works/:id` — Syncs `application_status` (`New Request`, `Processing`, `Pending Documents`, `Completed`, `Ready for Collection`, `Cancelled`) & triggers WhatsApp notification
- `GET /api/auth/users` · `POST /api/auth/users` · `PATCH /api/auth/users/:id` — Staff directory & RBAC management

### Real-Time Socket.IO Events (`/socket.io`)
- Server → Client: `message:new`, `message:updated`, `message:status`, `conversation:updated`, `automation:executed`
- Client → Server: `conversation:join`, `conversation:leave`
