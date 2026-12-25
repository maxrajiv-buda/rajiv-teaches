# Rajiv Teaches

A deployable course platform with learner accounts, a protected dashboard, durable SQLite storage, server-side enquiries, and Razorpay order creation, signature verification, and webhook-based course activation. It uses only Node.js built-ins, so there are no application packages to install.

## Free seven-day AI challenge

Open `ai-challenge.html` from the homepage. Seven authored lessons and paper-based practice activities teach prompting, factual verification, workflows, safety, inclusive design and a capstone. This open course works on static hosting or the Node service, requires no account or payment, and calls no AI or payment endpoint. Learners can optionally mark completion; the browser stores only seven local checkmarks, not exercise text, identity or a server enrollment. Clear them at any time. No certificate, hosted assessment or credential is claimed.

## Run locally

1. Install Node.js 24 LTS.
2. Checkout defaults to disabled. Copy `.env.example` to `.env` and, only for an approved isolated Razorpay test host, set all three test-mode values and `RAJIV_TEACHES_CHECKOUT_MODE=test`. The server reads environment variables directly; locally start it with `node --env-file=.env server.js` (or set those variables in your shell).
3. Open `http://localhost:3000`.
4. Run `npm test` on Node 24. The synthetic checkout fixture mocks the provider order and signs test events; no provider network call or real charge is made.

Without Razorpay credentials, contact forms work but checkout responds honestly that payments are not configured. Do not add real keys to Git or browser JavaScript.

## Deploy on a Node host

Deploy this repository to any Node.js host with persistent disk storage (for example, Render, Railway, Fly.io, a VPS, or Docker hosting).

- Build command: none
- Start command: `npm start`
- Health-check path: `/health`
- Required secrets: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`
- Optional port: `PORT` (most hosts supply this automatically)
- Set `NODE_ENV=production` and `RAJIV_TEACHES_DATA_DIR` to an **existing absolute writable mounted directory**. Startup fails if the directory is missing or implicit; the operator must separately prove it is a persistent volume. Preserve any existing SQLite database before changing paths. Use one Node instance until shared-store architecture is reviewed.
- `RAJIV_TEACHES_CHECKOUT_MODE` defaults to disabled. Test mode requires all three credentials and `rzp_test_` key ID. Live mode also requires `RAJIV_TEACHES_LIVE_CHECKOUT_APPROVED=true`, production mode and a `rzp_live_` key ID. Do not set those values until explicit launch approval.

For Docker, build with `docker build -t rajiv-teaches .`. At deployment, explicitly set `RAJIV_TEACHES_DATA_DIR=/app/data` with a mounted persistent directory writable by container UID 1000. No default database volume is assumed; prepare and verify the mount first.

Set the Razorpay test webhook URL to `https://YOUR-DOMAIN/api/payments/webhook` on the test host only. The Node service writes learners, enquiries, orders, payments and progress to SQLite. Do not enable live checkout until a persistent volume has passed a restart rehearsal and the full Razorpay test-mode capture and enrolment scenario passes.

### Verify a backup before a release

Mount the data directory and point `RAJIV_TEACHES_DATA_DIR` to it. The destination must already have a parent directory, writable only by the operator, and must not exist. Use a separate private disk or mounted backup location:

```sh
node scripts/database-backup.cjs snapshot /private-backup/rajiv-teaches-2026-12-21.sqlite
node scripts/database-backup.cjs verify /private-backup/rajiv-teaches-2026-12-21.sqlite
```

This creates a consistent SQLite snapshot (including committed WAL data), verifies the application tables and integrity, and refuses to replace another backup. Backups contain learner data and password hashes: encrypt at rest, restrict access, and do not commit or share them. Rehearse recovery by copying a verified snapshot as `rajiv-teaches.sqlite` into a **fresh disposable directory**, pointing a separate Node instance at it, then confirming learner login and progress after a restart. The command never overwrites or restores production.

## Before accepting real payments

1. Review the actual written curriculum (12 service-desk, 10 Japanese and 8 soft-skills lessons), exercises and published prices with the owner. No certificate, live teaching, guaranteed job or lesson-hour claims are made.
2. Add verified legal business name, support contact, privacy policy, terms, and refund/reconciliation procedure. Review prior payment records before using the strengthened webhook.
3. Configure a separately approved Razorpay test-mode host and perform its capture and enrolment rehearsal. The mocked fixture is not a real provider acceptance. Only enable live checkout after separate approval.
4. Configure TLS via the hosting provider and verify the `/health` endpoint.
5. Verify support and optional fulfilment communications separately. A valid client signature is pending capture; only a signed, matching captured webhook atomically grants access. A verified pending payment prevents another order while reconciliation is needed.

## API

- `GET /api/courses` — server-owned catalogue and prices (in paise).
- `POST /api/leads` — stores validated enquiries.
- `POST /api/auth/register`, `/api/auth/login`, `/api/auth/logout` — account and secure session lifecycle.
- `GET /api/me/dashboard` — authenticated learner dashboard and progress summary.
- `POST /api/orders` — creates a Razorpay order; prices are never trusted from the browser.
- `POST /api/payments/verify` — verifies Razorpay payment signatures before recording confirmation.
- `POST /api/payments/webhook` — authenticates the raw body before reading its event, validates captured status, currency, exact order amount and the payment/order pairing, and commits payment + enrollment + event receipt atomically; no duplicate activation.
- `GET /api/courses/:courseId/lessons/:lessonNumber` — authenticated paid learner’s written lesson, using no-store.
- `POST /api/courses/:courseId/progress` — records a completed lesson only for a paid, enrolled learner.
- `GET /health` — deployment health check.
