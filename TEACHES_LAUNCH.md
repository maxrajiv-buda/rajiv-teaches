# Rajiv Teaches launch verification

This is a prepared release, not a live enrollment service. The existing GitHub Pages host serves static HTML and cannot run the Node and SQLite endpoints. Do not use a static-page publication as evidence of a functioning checkout.

## Five release checks

1. Run `npm test` on Node 24 LTS. The suite uses temporary SQLite databases and mock checkout data.
2. Verify the student entry page, charter, keyboard navigation, dashboard search, lesson progress and sign-out.
3. Choose an existing Node host with a persistent mounted volume before deploying the API. Set `RAJIV_TEACHES_DATA_DIR` and validate the directory survives restart; preserve any existing database and rehearse backup/restore before changing locations.
4. On a staging URL, configure sandbox-only Razorpay credentials, verify order creation, signature verification and captured webhook processing, and confirm course access updates only after capture. Do not use live cards or secrets in Git.
5. Verify the first course has actual ready-to-use lessons and the provider/host, support channel, privacy notice, refund terms and applicable requirements are confirmed before opening payment to learners.

## First revenue gate

Start with one taught pilot and a sample lesson available for review. Review interest with consenting learners and confirm course delivery, booking/cancellation, access, refund and support before accepting payment. Publish a price only after approval. A pending verification is not a confirmed payment or permission to charge again. No fees, paid host, outbound emails, or real payments are authorised by this candidate.
