# Rajiv Teaches

A deployable course catalogue with a server-side enquiry endpoint and Razorpay order creation and payment-signature verification. It uses only Node.js built-ins, so there are no application packages to install.

## Run locally

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and add Razorpay **test-mode** keys. The server reads environment variables directly; locally start it with `node --env-file=.env server.js` (or set those variables in your shell).
3. Open `http://localhost:3000`.
4. Run `npm test` to verify the homepage and course API.

Without Razorpay credentials, contact forms work but checkout responds honestly that payments are not configured. Do not add real keys to Git or browser JavaScript.

## Deploy on a Node host

Deploy this repository to any Node.js host with persistent disk storage (for example, Render, Railway, Fly.io, a VPS, or Docker hosting).

- Build command: none
- Start command: `npm start`
- Health-check path: `/health`
- Required secrets: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`
- Optional port: `PORT` (most hosts supply this automatically)
- Persistent directory: `data/`

For Docker, build with `docker build -t rajiv-teaches .` and run with your secrets and a mounted `/app/data` volume.

Set the Razorpay webhook URL to `https://YOUR-DOMAIN/api/payments/webhook` **after implementing a host-specific durable database or webhook sink**. The current starter verifies browser-payment signatures and persists accepted enquiries/orders/payments in `data/*.ndjson`; a production site with meaningful volume should migrate those records to Postgres/Supabase and add authentication plus an email/WhatsApp fulfilment workflow.

## Before accepting real payments

1. Replace the course content placeholders with real lessons and resources.
2. Add your legal business name, support contact, privacy policy, terms, and refund policy.
3. Configure Razorpay test mode, complete test payments, then switch secrets to live mode.
4. Configure TLS via the hosting provider and verify the `/health` endpoint.
5. Set up fulfilment: email enrolled learners and grant authenticated course access only after a verified payment.

## API

- `GET /api/courses` — server-owned catalogue and prices (in paise).
- `POST /api/leads` — stores validated enquiries.
- `POST /api/orders` — creates a Razorpay order; prices are never trusted from the browser.
- `POST /api/payments/verify` — verifies Razorpay payment signatures before recording confirmation.
- `GET /health` — deployment health check.
