"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const ROOT = __dirname;
const DATA_DIRECTORY = path.join(ROOT, "data");
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_FILES = new Set(["index.html", "styles.css", "app.js"]);
const COURSES = {
  service_desk: { title: "IT Service Desk Mastery", amount: 149900 },
  japanese: { title: "Japanese for Beginners", amount: 99900 },
  soft_skills: { title: "Soft Skills for Professionals", amount: 79900 }
};
const MIME_TYPES = { ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

function send(response, status, body, type = "application/json; charset=utf-8") {
  response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin" });
  response.end(typeof body === "string" ? body : JSON.stringify(body));
}

async function readBody(request) {
  let body = "";
  for await (const part of request) {
    body += part;
    if (body.length > 16_384) throw new Error("Request body is too large");
  }
  return body;
}

async function readJson(request) {
  const body = await readBody(request);
  try { return JSON.parse(body || "{}"); } catch { throw new Error("Request must be valid JSON"); }
}

function cleanText(value, field, { required = false, max = 500 } = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (required && !text) throw new Error(`${field} is required`);
  if (text.length > max) throw new Error(`${field} is too long`);
  return text;
}

function validatePerson(payload) {
  const name = cleanText(payload.name, "Name", { required: true, max: 100 });
  const email = cleanText(payload.email, "Email", { required: true, max: 254 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address");
  return { name, email, phone: cleanText(payload.phone, "Phone", { max: 30 }) };
}

async function record(filename, entry) {
  await fsp.mkdir(DATA_DIRECTORY, { recursive: true });
  await fsp.appendFile(path.join(DATA_DIRECTORY, filename), `${JSON.stringify({ ...entry, recordedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
}

function paymentIsConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

async function razorpayOrder(receipt, amount) {
  const credentials = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const result = await fetch("https://api.razorpay.com/v1/orders", { method: "POST", headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/json" }, body: JSON.stringify({ amount, currency: "INR", receipt, notes: { product: "Rajiv Teaches course" } }) });
  if (!result.ok) throw new Error("Payment provider could not create an order");
  return result.json();
}

async function api(request, response, pathname) {
  try {
    if (request.method === "GET" && pathname === "/api/courses") return send(response, 200, COURSES);
    if (request.method === "GET" && pathname === "/health") return send(response, 200, { status: "ok" });
    if (request.method !== "POST") return send(response, 405, { error: "Method not allowed" });
    if (pathname === "/api/payments/webhook") {
      const body = await readBody(request);
      const signature = request.headers["x-razorpay-signature"];
      const expected = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET || "").update(body).digest("hex");
      if (!process.env.RAZORPAY_WEBHOOK_SECRET || typeof signature !== "string" || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return send(response, 400, { error: "Invalid webhook signature" });
      await record("webhooks.ndjson", { event: request.headers["x-razorpay-event"] || "unknown", payload: JSON.parse(body) });
      return send(response, 200, { status: "ok" });
    }
    const payload = await readJson(request);
    if (pathname === "/api/leads") {
      const person = validatePerson(payload);
      const course = cleanText(payload.course, "Course", { max: 100 });
      const message = cleanText(payload.message, "Message", { max: 1000 });
      await record("leads.ndjson", { ...person, course, message, source: "website" });
      return send(response, 201, { message: "Thanks — your enquiry has been received." });
    }
    if (pathname === "/api/orders") {
      if (!paymentIsConfigured()) return send(response, 503, { error: "Payments are not configured yet. Please contact us to enrol." });
      const person = validatePerson(payload);
      const course = COURSES[payload.courseId];
      if (!course) return send(response, 400, { error: "Select a valid course" });
      const receipt = `rt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      const order = await razorpayOrder(receipt, course.amount);
      await record("orders.ndjson", { ...person, courseId: payload.courseId, receipt, razorpayOrderId: order.id, amount: course.amount, status: "created" });
      return send(response, 201, { orderId: order.id, amount: course.amount, currency: "INR", keyId: process.env.RAZORPAY_KEY_ID, course: course.title });
    }
    if (pathname === "/api/payments/verify") {
      const orderId = cleanText(payload.razorpay_order_id, "Order ID", { required: true, max: 100 });
      const paymentId = cleanText(payload.razorpay_payment_id, "Payment ID", { required: true, max: 100 });
      const signature = cleanText(payload.razorpay_signature, "Signature", { required: true, max: 200 });
      const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "").update(`${orderId}|${paymentId}`).digest("hex");
      if (!process.env.RAZORPAY_KEY_SECRET || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return send(response, 400, { error: "Payment verification failed" });
      await record("payments.ndjson", { orderId, paymentId, status: "verified" });
      return send(response, 200, { message: "Payment verified. Your enrolment is confirmed." });
    }
    return send(response, 404, { error: "Not found" });
  } catch (error) {
    return send(response, 400, { error: error.message || "Unable to process the request" });
  }
}

async function serveFile(request, response, pathname) {
  const requested = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  if (!PUBLIC_FILES.has(requested)) return send(response, 404, "Not found", "text/plain; charset=utf-8");
  const filePath = path.resolve(ROOT, requested);
  if (!filePath.startsWith(`${ROOT}${path.sep}`)) return send(response, 403, "Forbidden", "text/plain; charset=utf-8");
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error("Not a file");
    response.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com" });
    fs.createReadStream(filePath).pipe(response);
  } catch { send(response, 404, "Not found", "text/plain; charset=utf-8"); }
}

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  if (pathname.startsWith("/api/") || pathname === "/health") return api(request, response, pathname);
  return serveFile(request, response, pathname);
});

if (require.main === module) server.listen(PORT, () => console.log(`Rajiv Teaches running on http://localhost:${PORT}`));
module.exports = { server, COURSES };
