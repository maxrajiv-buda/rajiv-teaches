# Rajiv Teaches launch verification

This is a prepared release, not a live enrollment service. The existing GitHub Pages host serves static HTML and cannot run the Node and SQLite endpoints. Do not use a static-page publication as evidence of a functioning checkout.

## Five release checks

1. Run `npm test` on Node 24 LTS. The suite uses temporary SQLite databases, a fake provider order response and authentic HMAC signatures over synthetic payment event JSON. It checks account scope, exact capture amount and currency, duplicate handling, lesson content, and fresh-process backup restoration without calling any payment service.
2. Verify the student entry page, charter, keyboard navigation, dashboard search, lesson progress and sign-out.
3. Choose an existing Node host with a persistent mounted volume before deploying the API. Set `NODE_ENV=production` and `RAJIV_TEACHES_DATA_DIR` to an existing absolute writable volume and validate the directory survives restart; preserve any existing database and rehearse backup/restore before changing locations.
4. On a staging URL, set `RAJIV_TEACHES_CHECKOUT_MODE=test`, configure all three sandbox-only Razorpay credentials, verify order creation, signature verification and captured webhook processing, and confirm course access updates only after capture. Do not use live cards or secrets in Git.
5. Owner-review the 30 written lessons and exercises, confirm prices and the provider/host, support channel, privacy notice, refund/reconciliation terms and applicable requirements before opening live checkout. Configure live mode only after explicit owner approval.

## Free learning gate

Verify the seven-day AI challenge from both a static host and the Node app. The open material is available without sign-in or card, has a local-only completion checklist and no model calls or enrollment records. No outbound welcome email is sent. Encourage use of fictional examples; learners can complete the entire week without any external AI tool. On a shared device clear the local checkmarks after practice.

## First revenue gate

Start with one taught pilot and a sample lesson available for review. Review interest with consenting learners and confirm course delivery, booking/cancellation, access, refund and support before accepting payment. Publish a price only after approval. A pending verification is not a confirmed payment or permission to charge again. No fees, paid host, outbound emails, or real payments are authorised by this candidate.
