# Rajiv Teaches

A deployable course platform with learner accounts, a protected dashboard, durable SQLite storage, server-side enquiries, and Razorpay order creation, signature verification, and webhook-based course activation. It uses only Node.js built-ins, so there are no application packages to install.

## Run locally

1. Install Node.js 24 LTS.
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
- To use a mounted volume, set RAJIV_TEACHES_DATA_DIR to its absolute path. Preserve the existing SQLite database before changing this path.
- Persistent directory: `data/` (contains the SQLite database; do not deploy without a persistent volume)

For Docker, build with `docker build -t rajiv-teaches .` and run with your secrets and a mounted `/app/data` volume.

Set the Razorpay test webhook URL to `https://YOUR-DOMAIN/api/payments/webhook` on the test host only. The Node service writes learners, enquiries, orders, payments and progress to SQLite. Do not enable live checkout until a persistent volume has passed a restart rehearsal and the full Razorpay test-mode capture and enrolment scenario passes.

### Verify a backup before a release

Mount the data directory and point `RAJIV_TEACHES_DATA_DIR` to it. The destination must already have a parent directory, writable only by the operator, and must not exist. Use a separate private disk or mounted backup location:

```sh
node scripts/database-backup.cjs snapshot /private-backup/rajiv-teaches-2026-12-21.sqlite
node scripts/database-backup.cjs verify /private-backup/rajiv-teaches-2026-12-21.sqlite
```

This creates a consistent SQLite snapshot (including committed WAL data), verifies the application tables and integrity, and refuses to replace another backup. Backups contain learner data and password hashes: encrypt at rest, restrict access, and do not commit or share them. Rehearse recovery by copying a verified snapshot as `rajiv-teaches.sqlite` into a **fresh disposable directory**, pointing a separate Node instance at it, then confirming learner login and progress after a restart. The command never overwrites or restores production.

## Before accepting real payments

1. Replace the course content placeholders with real lessons and resources.
2. Add your legal business name, support contact, privacy policy, terms, and refund policy.
3. Configure Razorpay test mode, complete test payments, then switch secrets to live mode.
4. Configure TLS via the hosting provider and verify the `/health` endpoint.
5. Set up fulfilment email. The app grants dashboard course access only after a verified `payment.captured` webhook.

## API

- `GET /api/courses` — server-owned catalogue and prices (in paise).
- `POST /api/leads` — stores validated enquiries.
- `POST /api/auth/register`, `/api/auth/login`, `/api/auth/logout` — account and secure session lifecycle.
- `GET /api/me/dashboard` — authenticated learner dashboard and progress summary.
- `POST /api/orders` — creates a Razorpay order; prices are never trusted from the browser.
- `POST /api/payments/verify` — verifies Razorpay payment signatures before recording confirmation.
- `POST /api/payments/webhook` — validates Razorpay’s raw-body signature, deduplicates events, and activates enrolments after capture.
- `POST /api/courses/:courseId/progress` — records a completed lesson only for a paid, enrolled learner.
- `GET /health` — deployment health check.
