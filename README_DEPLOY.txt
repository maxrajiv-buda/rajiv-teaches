
README — RajivTeaches Deployment & Next Steps
============================================

Files included:
- rajiv_teaches_prototype.html  (Homepage)
- rajiv_course_page.html       (Course listing + details)
- rajiv_lesson_page.html       (Lesson/player mockup)
- rajiv_dashboard.html         (Student dashboard mockup)

What I completed now:
1) Static clickable prototypes for homepage, course page, lesson page, dashboard.
2) Client-side enrollment/payment simulations (alerts).
3) A recommended, practical next-step plan to make the site production-ready.

Immediate next steps (prioritized)
---------------------------------
1) Choose hosting approach:
   - Fastest: Managed WordPress hosting (Hostinger/Bluehost). Upload content, use WP + TutorLMS or LearnPress.
   - More flexible / cheaper: VPS (DigitalOcean/Hetzner) with Node/Express or PHP + MySQL.
2) Buy domain (GoDaddy/Namecheap/BigRock). Point DNS to your host.
3) SSL (Let's Encrypt or provider-managed).
4) Payment gateway (Razorpay recommended for India). You WILL need a server endpoint to create orders and verify webhooks.
5) Video hosting: Vimeo Pro (secure), YouTube unlisted (easier), or AWS S3 + CloudFront (secure + scalable).
6) Backend & DB: Small Node/Express app with MongoDB/Postgres or WordPress with LMS plugin.
7) Implement authentication (JWT/session) and student enrollments persistence.
8) Set up email (SMTP) and WhatsApp notifications for confirmations (Twilio/WhatsApp Business API).

Razorpay: Minimal Node/Express example (create order & verify webhook)
--------------------------------------------------------------------
1) Create an account on Razorpay, get KEY_ID and KEY_SECRET (test mode first).
2) Server: create order (Node.js example)

// Install: npm i express body-parser crypto razorpay
const express = require('express');
const Razorpay = require('razorpay');
const bodyParser = require('body-parser');
const crypto = require('crypto');
const app = express();
app.use(bodyParser.json());

const razorpay = new Razorpay({ key_id: 'YOUR_KEY_ID', key_secret: 'YOUR_KEY_SECRET' });

app.post('/create-order', async (req, res) => {
  const { amount, currency, receipt } = req.body; // amount in paise e.g., 149900 for ₹1,499.00
  const order = await razorpay.orders.create({ amount, currency, receipt });
  res.json(order);
});

// webhook verification
app.post('/razorpay-webhook', (req, res) => {
  const secret = 'YOUR_WEBHOOK_SECRET'; // configure in Razorpay dashboard
  const shasum = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body)).digest('hex');
  if (shasum === req.headers['x-razorpay-signature']) {
    // verify event and update enrollment/payment status
    res.status(200).send('ok');
  } else {
    res.status(400).send('invalid');
  }
});

app.listen(3000, () => console.log('Server running on port 3000'));

WordPress option (quicker, less coding)
---------------------------------------
- Buy hosting with one-click WordPress. Install TutorLMS or LearnPress plugin.
- Use Astra / Neve theme (lightweight) and customize header/footer to match prototype.
- Use WooCommerce + Razorpay plugin for payments (handles payments + email confirmations).
- Create courses as custom post types via LMS plugin and attach lessons (video embeds).

Video hosting recommendations
-----------------------------
- Vimeo Pro: private videos, domain-level privacy, good player and analytics.
- YouTube (unlisted): free, easy embedding, but less private.
- AWS S3 + CloudFront: best for scale & security but costs more setup.

Additional production considerations
-----------------------------------
- Backups: Ensure daily backups for DB and files.
- Analytics: Google Analytics + Search Console.
- Legal: Privacy Policy, T&C, and refund policy for paid courses.
- Pricing & Offers: Set introductory discounts and coupon codes for first learners.

If you want, I can now:
- Convert the HTML prototype into a WordPress theme scaffold (PHP files + CSS) and package as a zip.
- Build a small Node/Express backend for order creation + enrollment saving into a simple SQLite / MongoDB.
- Integrate Razorpay test flow into the prototypes (client + server sample).
- Set up a deployment guide tailored to Hostinger (step-by-step).

Which of the above would you like me to do next immediately?
(You asked me to do all steps one by one — I've already completed the static prototypes and provided a full deployment plan.
I can now create either the WordPress theme scaffold OR the simple Node/Express backend for payments & enrollments.)
