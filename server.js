"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const EXPIRED_SESSION_CLEANUP_INTERVAL=60_000;
let lastSessionCleanup=0;
const ROOT = __dirname, PORT = Number(process.env.PORT || 3000), SESSION_DAYS = 14;
const configuredDirectory = process.env.RAJIV_TEACHES_DATA_DIR;
if (process.env.NODE_ENV === "production") {
  if (!configuredDirectory || !path.isAbsolute(configuredDirectory)) throw Error("Production requires an explicit absolute persistent RAJIV_TEACHES_DATA_DIR.");
  const stat = fs.statSync(configuredDirectory);
  if (!stat.isDirectory()) throw Error("Production data directory must already exist.");
  fs.accessSync(configuredDirectory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
}
const DATA_DIRECTORY = path.resolve(configuredDirectory || path.join(ROOT, "data"));
const PUBLIC_FILES = new Set(["index.html", "styles.css", "app.js", "brand-mark.svg", "ai-challenge.html", "ai-challenge.js"]);
const COURSES = { service_desk: { title: "IT Service Desk Mastery", amount: 149900, lessons: 12 }, japanese: { title: "Japanese for Beginners", amount: 99900, lessons: 10 }, soft_skills: { title: "Soft Skills for Professionals", amount: 79900, lessons: 8 } };
// The written curriculum is first-party starter learning material, not a credential.
const LESSONS = {
  service_desk: [
    ["What a service desk owes its customers", "A service desk is the entry point for help with business technology. Record affected service, user impact, start time and evidence before deciding priority. Separate observations from assumptions; a caller's urgency alone does not determine impact.", "Write an intake for a colleague whose shared printer stopped working. Include impact, workaround and the next owner."],
    ["Incident or service request?", "An incident is an unplanned interruption or degradation. A request is a standard desired service such as approved software access. Use the correct workflow to set expectations and obtain authorization where required.", "Classify three tickets: a failed login, a new laptop request and slow shared files. Explain each choice."],
    ["Triage and prioritization", "Estimate impact by users, service criticality and work blocked. Combine impact with time sensitivity using the organization's published matrix. Escalate unknown critical impact instead of guessing.", "Write priority and rationale for one payroll outage and one isolated display issue. State what could change the priority."],
    ["A useful incident record", "Record symptoms, timestamps, scope, environment, actions tried and results. Redact secrets and unnecessary personal details. A clear handoff prevents another analyst from repeating the investigation.", "Create a six-line timeline for an intermittent VPN issue, using placeholders rather than real credentials."],
    ["Troubleshooting with hypotheses", "Start with safe, reversible checks such as known-outage status and reproduction. Change one variable at a time, record the result and avoid unapproved production changes. Test the workaround before declaring recovery.", "List three hypotheses for a browser-only error, one safe check for each and a stop condition."],
    ["SLA clocks and expectations", "An SLA specifies a measurable commitment, such as response or restoration time, and its business hours and exemptions. Track the deadline and next update separately; do not promise an exact restoration time without evidence.", "Draft a customer update that names the current impact and next communication time without promising a fix."],
    ["Escalation and ownership", "Escalate to the team with authority and expertise, including evidence, impact, attempts and an explicit ask. The original owner still monitors progress until responsibility is accepted.", "Write an escalation summary for a database connection outage with a clear request and update deadline."],
    ["Major incident communications", "Declare a major incident according to local criteria. Establish a coordinator, technical workstream and update rhythm. Communicate confirmed facts and avoid speculative causes or exposed customer data.", "Prepare a status note with four fields: impact, action underway, workaround and next update."],
    ["Problem management and RCA", "A problem investigates underlying or recurring incident causes. Distinguish the triggering event, contributing conditions and evidence. A corrective action needs an owner, due date and a measurable check.", "Given three repeat connectivity incidents, identify one hypothesis to validate and one prevention measure."],
    ["Knowledge articles and shift handover", "Write audience, symptoms, prerequisites, steps, verification and safe rollback. Avoid embedding passwords or unique customer details. Update the article after evidence disproves a step.", "Draft a short knowledge article for a safe read-only diagnostic and a handoff note."],
    ["Service quality and reporting", "SLA attainment, repeat incidents, resolution time and customer satisfaction answer different questions. Check denominators and time windows before comparing results. Never improve a metric by suppressing valid tickets.", "For 90 on-time resolutions out of 100 eligible incidents, compute attainment and name one limitation."],
    ["Capstone: restore service responsibly", "A good service owner coordinates triage, documentation, communication, resolution verification and learning. Separate technical restoration from closing the customer's case.", "Create an intake, triage rationale, escalation, status update, verification and follow-up for a fictional file-sharing outage."]
  ],
  japanese: [
    ["Greet someone politely", "こんにちは (konnichiwa) means hello. おはようございます (ohayō gozaimasu) is a polite morning greeting; こんばんは (konbanwa) is used in the evening. ありがとうございます (arigatō gozaimasu) means thank you politely.", "Write a three-turn morning greeting with thanks. Say each line slowly."],
    ["Hiragana and basic sounds", "Japanese has five basic vowel sounds: あ a, い i, う u, え e, お o. Keep sounds short unless a long vowel is indicated; mora timing matters. Hiragana represents sounds and common grammatical elements.", "Copy あいうえお and read them in reverse. Practise かきくけこ (ka, ki, ku, ke, ko)."],
    ["Katakana and loanwords", "Katakana commonly represents borrowed words and names. コーヒー (kōhī) means coffee; the long-vowel mark ー extends a sound. Japanese adapted pronunciation may differ from the original word.", "Read カメラ (kamera), テレビ (terebi) and コーヒー (kōhī). Write three flashcards."],
    ["Introduce yourself with です", "わたしは…です (watashi wa … desu) is a polite self-introduction; は is pronounced wa when it marks the topic. はじめまして (hajimemashite) is used on first meeting someone. よろしくおねがいします is a conventional polite closing.", "Build an introduction using a fictional name and role. Read it aloud twice."],
    ["Ask simple questions", "Add か at the end of a polite sentence to form a question: これはなんですか (kore wa nan desu ka), What is this? これ and それ refer to things near the speaker and listener respectively.", "Ask what two objects are and answer using です."],
    ["Numbers and time", "いち, に, さん, よん, ご are one through five. じ indicates o'clock; さんじ (san-ji) means three o'clock. Time expressions have conventional irregular readings: よじ means four o'clock.", "Practise saying one through five; create a short schedule with いちじ, さんじ and よじ."],
    ["Polite verbs", "たべます (tabemasu) means eat; のみます (nomimasu) means drink. In many simple sentences を (pronounced o) marks an object: みずをのみます (mizu o nomimasu), I drink water. The subject is often omitted when clear.", "Write two statements about food and drink with を."],
    ["Requests and clarification", "すみません (sumimasen) politely attracts attention or apologizes. もういちどおねがいします (mō ichido onegai shimasu) requests repetition. わかりません (wakarimasen) means I do not understand.", "Role-play asking someone to repeat a direction; thank them afterwards."],
    ["Workplace greetings and courtesy", "おつかれさまです (otsukaresama desu) is a conventional workplace acknowledgement among colleagues. おはようございます is a safe polite morning greeting. Forms of address depend on workplace norms; avoid assuming familiarity.", "Write a greeting to a colleague and a polite request to repeat one detail."],
    ["Capstone: a short conversation", "Combine a greeting, introduction, a simple question and thanks. Focus on intelligibility and courtesy rather than speed. Practise kana reading and use a dictionary to check unfamiliar words.", "Write a six-turn dialogue for meeting a new colleague, asking what an object is and closing politely."]
  ],
  soft_skills: [
    ["Listen before answering", "Active listening means letting the person finish, paraphrasing key information and checking your understanding. Distinguish what they said from your interpretation.", "Write a paraphrase for a colleague worried about a project deadline; ask one clarifying question."],
    ["Clear written communication", "Put the purpose and action first. Use short, specific sentences and state a deadline, owner and relevant context. Remove ambiguous wording and sensitive details that the recipient does not need.", "Rewrite 'please fix this soon' as a clear, respectful work request."],
    ["Feedback that helps", "Describe a specific situation, observed behavior and impact, then discuss a concrete next step. Avoid labeling the person's character. Invite their perspective before deciding what should change.", "Draft feedback for a missed handoff using observable facts and one supportive action."],
    ["Resolve a disagreement", "Separate interests from positions. Acknowledge the other person's constraint, agree on shared outcomes and offer options with tradeoffs. Escalate respectfully if authority is missing.", "Role-play two teams disagreeing on a deadline; identify shared interests and two options."],
    ["Stakeholders and expectations", "Identify who owns decisions, who executes and who needs timely information. Agree on success criteria and a communication rhythm. Report risks early with an actionable ask.", "Make a stakeholder map for a fictional team launch and draft a one-paragraph status update."],
    ["Prepare interview evidence", "A STAR answer describes Situation, Task, Action and Result. Be explicit about your own contribution and use honest evidence. Do not invent metrics or exaggerate authority.", "Outline one real experience privately using STAR; mark what you know versus what you would need to verify."],
    ["Manage time and boundaries", "Sort tasks by impact, urgency and dependencies. Protect focus time and clarify tradeoffs when work exceeds capacity. Declining with a reason and an alternative can be more helpful than overpromising.", "Plan a day with two urgent requests and a fixed deadline; write a respectful renegotiation message."],
    ["Capstone: a workplace scenario", "Apply listening, clear writing, feedback, expectation management and honest evidence. Review how your wording affects trust and whether each next action is realistic.", "Prepare an intake question, short written update, disagreement response and final reflection for a delayed project."]
  ]
};
function lessonFor(courseId, lessonNumber) {
  const row = LESSONS[courseId]?.[lessonNumber - 1];
  return row ? {courseId, lessonNumber, title:row[0], explanation:row[1], practice:row[2]} : null;
}

const MIME_TYPES = { ".svg": "image/svg+xml", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
if (process.env.NODE_ENV !== "production") fs.mkdirSync(DATA_DIRECTORY, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIRECTORY, "rajiv-teaches.sqlite"));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL,phone TEXT,course TEXT,message TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,receipt TEXT NOT NULL UNIQUE,user_id INTEGER NOT NULL REFERENCES users(id),course_id TEXT NOT NULL,amount INTEGER NOT NULL,razorpay_order_id TEXT UNIQUE,status TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,razorpay_payment_id TEXT NOT NULL UNIQUE,razorpay_order_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS enrollments(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),course_id TEXT NOT NULL,payment_status TEXT NOT NULL,enrolled_at TEXT NOT NULL,UNIQUE(user_id,course_id));
CREATE TABLE IF NOT EXISTS lesson_progress(user_id INTEGER NOT NULL REFERENCES users(id),course_id TEXT NOT NULL,lesson_number INTEGER NOT NULL,completed_at TEXT NOT NULL,PRIMARY KEY(user_id,course_id,lesson_number));
CREATE TABLE IF NOT EXISTS lesson_bookmarks(user_id INTEGER NOT NULL,course_id TEXT NOT NULL,lesson_number INTEGER NOT NULL CHECK(lesson_number>0),saved_at TEXT NOT NULL,PRIMARY KEY(user_id,course_id,lesson_number),FOREIGN KEY(user_id,course_id) REFERENCES enrollments(user_id,course_id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS webhook_events(event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,received_at TEXT NOT NULL);`);
function send(res,status,body,type="application/json; charset=utf-8",headers={}) { res.writeHead(status,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"strict-origin-when-cross-origin",...headers}); res.end(typeof body === "string" ? body : JSON.stringify(body)); }
const jsonError=(message,status=400)=>Object.assign(Error(message),{status});
async function readBody(req) {
  const chunks=[];
  let size=0;
  for await(const part of req.iterator({destroyOnReturn:false})) {
    size+=part.length;
    if(size>16384){req.resume();throw jsonError("Request body is too large",413);}
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}
async function readJson(req){
  const bytes=await readBody(req);
  if(!bytes.length)return {};
  let payload;
  try{payload=JSON.parse(bytes.toString("utf8"));}catch{throw jsonError("Request must be valid JSON");}
  if(payload===null||Array.isArray(payload)||typeof payload!=="object")throw jsonError("Request must be a JSON object");
  return payload;
}
const getCourse=id=>typeof id==="string"&&Object.hasOwn(COURSES,id)?COURSES[id]:undefined;
const now=()=>new Date().toISOString();
function clean(value,field,{required=false,max=500}={}){const text=typeof value==="string"?value.trim():"";if(required&&!text)throw Error(`${field} is required`);if(text.length>max)throw Error(`${field} is too long`);return text;}
function person(payload,passwordRequired=false){const name=clean(payload.name,"Name",{required:true,max:100}),email=clean(payload.email,"Email",{required:true,max:254}).toLowerCase(),password=clean(payload.password,"Password",{required:passwordRequired,max:200});if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error("Enter a valid email address");if(passwordRequired&&password.length<10)throw Error("Use a password with at least 10 characters");return {name,email,password,phone:clean(payload.phone,"Phone",{max:30})};}
function getCookie(req,name){const part=(req.headers.cookie||"").split(";").map(v=>v.trim()).find(v=>v.startsWith(`${name}=`));if(!part)return "";try{return decodeURIComponent(part.slice(name.length+1));}catch{return "";}}
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
function userFor(req){const token=getCookie(req,"rt_session");if(!token)return null;const row=db.prepare("SELECT users.id,users.name,users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?").get(hash(token),now());return row?{id:Number(row.id),name:row.name,email:row.email}:null;}
function requireUser(req){const user=userFor(req);if(!user){const e=Error("Please sign in to continue");e.status=401;throw e;}return user;}
function hashPassword(password,salt=crypto.randomBytes(16).toString("hex")){return `${salt}:${crypto.scryptSync(password,salt,64).toString("hex")}`;}
function validPassword(password,stored){const [salt,storedHash]=stored.split(":");const actual=crypto.scryptSync(password,salt,64).toString("hex");return crypto.timingSafeEqual(Buffer.from(storedHash,"hex"),Buffer.from(actual,"hex"));}
function session(userId){if(Date.now()-lastSessionCleanup>EXPIRED_SESSION_CLEANUP_INTERVAL){db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(now());lastSessionCleanup=Date.now();}const token=crypto.randomBytes(32).toString("base64url"),expiresAt=new Date(Date.now()+SESSION_DAYS*86400000).toISOString();db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(hash(token),userId,expiresAt);return `rt_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS*86400}${process.env.NODE_ENV==="production"?"; Secure":""}`;}
function dashboard(user) {
  const progressFor = db.prepare("SELECT lesson_number,completed_at FROM lesson_progress WHERE user_id=? AND course_id=? AND lesson_number BETWEEN 1 AND ?");
  const bookmarksFor = db.prepare("SELECT lesson_number AS lessonNumber,saved_at AS savedAt FROM lesson_bookmarks WHERE user_id=? AND course_id=? AND lesson_number BETWEEN 1 AND ? ORDER BY saved_at DESC,lesson_number ASC");
  const enrollments = db.prepare("SELECT course_id,payment_status,enrolled_at FROM enrollments WHERE user_id=? ORDER BY enrolled_at DESC")
    .all(user.id).flatMap(row => {
      const course = Object.hasOwn(COURSES, row.course_id) ? COURSES[row.course_id] : null;
      if (!course) return [];
      const progress = progressFor.all(user.id, row.course_id, course.lessons);
      const completed = new Set(progress.map(entry => Number(entry.lesson_number)));
      const latest = progress.reduce((time,entry)=>Number.isFinite(Date.parse(entry.completed_at))
        ? Math.max(time,Date.parse(entry.completed_at)) : time, -Infinity);
      const lastCompletedAt = Number.isFinite(latest) ? new Date(latest).toISOString() : null;
      let nextLesson = null;
      if (row.payment_status === "captured") {
        for (let lesson = 1; lesson <= course.lessons; lesson++) {
          if (!completed.has(lesson)) { nextLesson = lesson; break; }
        }
      }
      return { courseId: row.course_id, title: course.title, lessons: course.lessons, completed: completed.size, completedLessons: [...completed].sort((a,b)=>a-b), nextLesson,lastCompletedAt,
        paymentStatus: row.payment_status, enrolledAt: row.enrolled_at, bookmarks: row.payment_status === "captured" ? bookmarksFor.all(user.id,row.course_id,course.lessons) : [] };
    });
  return { user, enrollments };
}
function paymentConfigured(){
  const mode=process.env.RAJIV_TEACHES_CHECKOUT_MODE,key=process.env.RAZORPAY_KEY_ID||"";
  return Boolean(process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET &&
    ((mode==="test"&&key.startsWith("rzp_test_")) ||
     (mode==="live"&&key.startsWith("rzp_live_")&&process.env.NODE_ENV==="production"&&process.env.RAJIV_TEACHES_LIVE_CHECKOUT_APPROVED==="true")));
}
const providerId = (value,prefix) => typeof value==="string" && value.length<=100 && new RegExp("^"+prefix+"_[A-Za-z0-9]+$").test(value);
function validSignature(signature,expected){
  return typeof signature==="string"&&/^[0-9a-f]{64}$/i.test(signature)&&crypto.timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(expected,"hex"));
}
async function createRazorpayOrder(receipt,amount){
  const credentials=Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  let order;
  try {
    const response=await fetch("https://api.razorpay.com/v1/orders",{method:"POST",signal:AbortSignal.timeout(15000),redirect:"error",headers:{Authorization:`Basic ${credentials}`,"Content-Type":"application/json"},body:JSON.stringify({amount,currency:"INR",receipt,notes:{product:"Rajiv Teaches course"}})});
    if(!response.ok)throw Error();
    order=await response.json();
  }catch{throw jsonError("Payment provider unavailable; no course access has been granted.",502);}
  if(!providerId(order?.id,"order")||order.amount!==amount||order.currency!=="INR"||order.receipt!==receipt||order.status!=="created")
    throw jsonError("Payment provider returned an unexpected order.",502);
  return order;
}
function transaction(run){
  db.exec("BEGIN IMMEDIATE");
  try{const result=run();db.exec("COMMIT");return result;}
  catch(error){db.exec("ROLLBACK");throw error;}
}
function matchingPayment(orderId,paymentId){
  const byOrder=db.prepare("SELECT razorpay_payment_id,status FROM payments WHERE razorpay_order_id=?").get(orderId);
  const byPayment=db.prepare("SELECT razorpay_order_id FROM payments WHERE razorpay_payment_id=?").get(paymentId);
  if((byOrder&&byOrder.razorpay_payment_id!==paymentId)||(byPayment&&byPayment.razorpay_order_id!==orderId))
    throw jsonError("Payment does not match the recorded order.",409);
  return byOrder;
}
function captureOrder(payment){
  if(!payment||payment.entity!=="payment"||payment.status!=="captured"||payment.captured!==true||
    !providerId(payment.order_id,"order")||!providerId(payment.id,"pay")||!Number.isSafeInteger(payment.amount)||
    payment.amount<=0||payment.currency!=="INR"||(payment.amount_refunded!==undefined&&payment.amount_refunded!==0))
    throw jsonError("Invalid captured payment.",400);
  const order=db.prepare("SELECT * FROM orders WHERE razorpay_order_id=?").get(payment.order_id);
  if(!order)throw jsonError("Captured order is not recorded; retry or reconcile.",409);
  if(!getCourse(order.course_id)||order.amount!==payment.amount)throw jsonError("Captured amount does not match the course order.",400);
  const prior=matchingPayment(payment.order_id,payment.id);
  if(order.status==="captured"){if(!prior||prior.status!=="captured")throw jsonError("Captured order needs reconciliation.",409);return;}
  if(order.status!=="created"||(prior&&prior.status!=="verified"))throw jsonError("Order needs payment reconciliation.",409);
  db.prepare("INSERT INTO payments(razorpay_payment_id,razorpay_order_id,status,created_at) VALUES(?,?,?,?) ON CONFLICT(razorpay_payment_id) DO UPDATE SET status='captured'").run(payment.id,payment.order_id,"captured",now());
  db.prepare("UPDATE orders SET status='captured' WHERE id=?").run(order.id);
  db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,?,?) ON CONFLICT(user_id,course_id) DO UPDATE SET payment_status='captured'").run(order.user_id,order.course_id,"captured",now());
}
const orderRequests=new Set();
async function handleWebhook(req,res){
  const body=await readBody(req),secret=process.env.RAZORPAY_WEBHOOK_SECRET;
  if(!secret||!validSignature(req.headers["x-razorpay-signature"],crypto.createHmac("sha256",secret||"").update(body).digest("hex")))return send(res,400,{error:"Invalid webhook signature"});
  let event;
  try{event=JSON.parse(body.toString("utf8"));}catch{return send(res,400,{error:"Invalid webhook body"});}
  if(!event||event.entity!=="event"||typeof event.event!=="string")return send(res,400,{error:"Invalid webhook event"});
  // The event header is not part of the signed body. Derive deduplication from authenticated bytes and also enforce the unique payment/order pair.
  if(event.event!=="payment.captured")return send(res,200,{status:"ignored"});
  const eventId="body:"+hash(body);
  const status=transaction(()=>{
    if(db.prepare("SELECT 1 FROM webhook_events WHERE event_id=?").get(eventId))return "duplicate";
    captureOrder(event.payload?.payment?.entity);
    db.prepare("INSERT INTO webhook_events(event_id,event_type,received_at) VALUES(?,?,?)").run(eventId,event.event,now());
    return "ok";
  });
  return send(res,200,{status});
}
async function api(req,res,pathname){try{
  if(req.method==="GET"&&pathname==="/api/courses")return send(res,200,COURSES);if(req.method==="GET"&&pathname==="/health")return send(res,200,{status:"ok"});if(req.method==="GET"&&pathname==="/api/auth/me")return send(res,200,{user:userFor(req)});if(req.method==="GET"&&pathname==="/api/me/dashboard")return send(res,200,dashboard(requireUser(req)));
  const lessonMatch=pathname.match(/^\/api\/courses\/([a-z_]+)\/lessons\/([1-9][0-9]*)$/);
  if(req.method==="GET"&&lessonMatch){
    const user=requireUser(req),courseId=lessonMatch[1],course=getCourse(courseId),lessonNumber=Number(lessonMatch[2]);
    const lesson=course&&Number.isSafeInteger(lessonNumber)&&lessonNumber<=course.lessons?lessonFor(courseId,lessonNumber):null;
    if(!lesson)return send(res,404,{error:"Lesson not found"});
    if(!db.prepare("SELECT 1 FROM enrollments WHERE user_id=? AND course_id=? AND payment_status='captured'").get(user.id,courseId))
      return send(res,403,{error:"You are not enrolled in this course"});
    return send(res,200,lesson);
  }
  if(req.method!=="POST")return send(res,405,{error:"Method not allowed"},undefined,{Allow:"POST"});
  if(pathname==="/api/payments/webhook")return await handleWebhook(req,res);
  const payload=await readJson(req);
  if(pathname==="/api/auth/register"){const p=person(payload,true);if(db.prepare("SELECT 1 FROM users WHERE email=?").get(p.email))return send(res,409,{error:"An account with this email already exists"});const result=db.prepare("INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)").run(p.name,p.email,hashPassword(p.password),now());const user={id:Number(result.lastInsertRowid),name:p.name,email:p.email};return send(res,201,{user},undefined,{"Set-Cookie":session(user.id)});}
  if(pathname==="/api/auth/login"){const email=clean(payload.email,"Email",{required:true,max:254}).toLowerCase(),password=clean(payload.password,"Password",{required:true,max:200}),row=db.prepare("SELECT * FROM users WHERE email=?").get(email);if(!row||!validPassword(password,row.password_hash))return send(res,401,{error:"Invalid email or password"});const user={id:Number(row.id),name:row.name,email:row.email};return send(res,200,{user},undefined,{"Set-Cookie":session(user.id)});}
  if(pathname==="/api/auth/logout"){const token=getCookie(req,"rt_session");if(token)db.prepare("DELETE FROM sessions WHERE token_hash=?").run(hash(token));return send(res,200,{status:"ok"},undefined,{"Set-Cookie":"rt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"});}
  if(pathname==="/api/leads"){const p=person(payload),course=clean(payload.course,"Course",{max:100}),message=clean(payload.message,"Message",{max:1000});db.prepare("INSERT INTO leads(name,email,phone,course,message,created_at) VALUES(?,?,?,?,?,?)").run(p.name,p.email,p.phone,course,message,now());return send(res,201,{message:"Thanks — your enquiry has been received."});}
  if(pathname==="/api/orders"){
    const user=requireUser(req);
    if(!paymentConfigured())return send(res,503,{error:"Checkout is not available yet. Please send an enquiry."});
    const course=getCourse(payload.courseId);if(!course)return send(res,400,{error:"Select a valid course"});
    const key=user.id+":"+payload.courseId;
    if(orderRequests.has(key))return send(res,409,{error:"An order is already being created. Wait before retrying."});
    if(db.prepare("SELECT 1 FROM payments JOIN orders ON orders.razorpay_order_id=payments.razorpay_order_id WHERE orders.user_id=? AND orders.course_id=? AND payments.status='verified'").get(user.id,payload.courseId))
      return send(res,409,{error:"A payment is awaiting capture. Contact us before paying again."});
    if(db.prepare("SELECT 1 FROM enrollments WHERE user_id=? AND course_id=? AND payment_status='captured'").get(user.id,payload.courseId))
      return send(res,409,{error:"You already have access to this course."});
    orderRequests.add(key);
    try{
      const receipt=`rt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,order=await createRazorpayOrder(receipt,course.amount);
      db.prepare("INSERT INTO orders(receipt,user_id,course_id,amount,razorpay_order_id,status,created_at) VALUES(?,?,?,?,?,'created',?)").run(receipt,user.id,payload.courseId,course.amount,order.id,now());
      return send(res,201,{orderId:order.id,amount:course.amount,currency:"INR",keyId:process.env.RAZORPAY_KEY_ID,course:course.title,prefill:{name:user.name,email:user.email}});
    }finally{orderRequests.delete(key);}
  }
  if(pathname==="/api/payments/verify"){
    const user=requireUser(req),paymentId=clean(payload.razorpay_payment_id,"Payment ID",{required:true,max:100}),orderId=clean(payload.razorpay_order_id,"Order ID",{required:true,max:100}),signature=payload.razorpay_signature;
    if(!providerId(orderId,"order")||!providerId(paymentId,"pay"))return send(res,400,{error:"Invalid payment identifiers"});
    const order=db.prepare("SELECT * FROM orders WHERE razorpay_order_id=? AND user_id=?").get(orderId,user.id);
    if(!order)return send(res,400,{error:"Unknown payment order"});
    const secret=process.env.RAZORPAY_KEY_SECRET,expected=crypto.createHmac("sha256",secret||"").update(`${order.razorpay_order_id}|${paymentId}`).digest("hex");
    if(!secret||!validSignature(signature,expected))return send(res,400,{error:"Payment verification failed"});
    transaction(()=>{
      if(!matchingPayment(orderId,paymentId))db.prepare("INSERT INTO payments(razorpay_payment_id,razorpay_order_id,status,created_at) VALUES(?,?,?,?)").run(paymentId,orderId,"verified",now());
    });
    return send(res,200,{message:order.status==="captured"?"Payment captured. Course access is available.":"Payment verified. Course access activates after payment capture."});
  }
  const bookmarkMatch=pathname.match(/^\/api\/courses\/([a-z_]+)\/bookmarks$/);
  if(bookmarkMatch){
    const user=requireUser(req), courseId=bookmarkMatch[1], course=getCourse(courseId);
    if((req.headers["content-type"]||"").split(";")[0].trim().toLowerCase()!=="application/json")return send(res,415,{error:"Send bookmarks as JSON."});
    const {lessonNumber,bookmarked}=payload;
    if(!course||!Number.isInteger(lessonNumber)||lessonNumber<1||lessonNumber>course.lessons||typeof bookmarked!=="boolean"){
      return send(res,400,{error:"Select a valid lesson and bookmark state."});
    }
    if(!db.prepare("SELECT 1 FROM enrollments WHERE user_id=? AND course_id=? AND payment_status='captured'").get(user.id,courseId)){
      return send(res,403,{error:"You are not enrolled in this course"});
    }
    if(!bookmarked){
      db.prepare("DELETE FROM lesson_bookmarks WHERE user_id=? AND course_id=? AND lesson_number=?").run(user.id,courseId,lessonNumber);
      return send(res,200,{lessonNumber,bookmarked:false,savedAt:null});
    }
    db.prepare("INSERT OR IGNORE INTO lesson_bookmarks(user_id,course_id,lesson_number,saved_at) VALUES(?,?,?,?)").run(user.id,courseId,lessonNumber,now());
    const {saved_at:savedAt}=db.prepare("SELECT saved_at FROM lesson_bookmarks WHERE user_id=? AND course_id=? AND lesson_number=?").get(user.id,courseId,lessonNumber);
    return send(res,200,{lessonNumber,bookmarked:true,savedAt});
  }
  const match=pathname.match(/^\/api\/courses\/([a-z_]+)\/progress$/);if(match){const user=requireUser(req),course=getCourse(match[1]),lesson=payload.lessonNumber,desired=Object.hasOwn(payload,"completed")?payload.completed:true;if(typeof desired!=="boolean")return send(res,400,{error:"Invalid progress state"});if(!course||!Number.isInteger(lesson)||lesson<1||lesson>course.lessons)return send(res,400,{error:"Invalid lesson"});if(!db.prepare("SELECT 1 FROM enrollments WHERE user_id=? AND course_id=? AND payment_status='captured'").get(user.id,match[1]))return send(res,403,{error:"You are not enrolled in this course"});if(!desired){db.prepare("DELETE FROM lesson_progress WHERE user_id=? AND course_id=? AND lesson_number=?").run(user.id,match[1],lesson);return send(res,200,{status:"not_completed"});}db.prepare("INSERT OR IGNORE INTO lesson_progress(user_id,course_id,lesson_number,completed_at) VALUES(?,?,?,?)").run(user.id,match[1],lesson,now());return send(res,201,{status:"completed"});}
  return send(res,404,{error:"Not found"});
}catch(error){return send(res,error.status||400,{error:error.message||"Unable to process the request"});}}
async function staticFile(req,res,pathname){if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,"Method not allowed","text/plain; charset=utf-8",{Allow:"GET, HEAD"});let requested;try{requested=pathname==="/"?"index.html":decodeURIComponent(pathname).replace(/^\/+/,"");}catch{return send(res,400,"Malformed path","text/plain; charset=utf-8");}if(!PUBLIC_FILES.has(requested))return send(res,404,"Not found","text/plain; charset=utf-8");const filePath=path.resolve(ROOT,requested);try{const stat=await fsp.stat(filePath);if(!stat.isFile())throw Error();res.writeHead(200,{"Content-Type":MIME_TYPES[path.extname(filePath)]||"application/octet-stream","X-Content-Type-Options":"nosniff","Content-Security-Policy":requested==="ai-challenge.html"?"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'":"default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com"});if(req.method==="HEAD")return res.end();fs.createReadStream(filePath).on("error",()=>res.destroy()).pipe(res);}catch{send(res,404,"Not found","text/plain; charset=utf-8");}}
const server=http.createServer(async(req,res)=>{let pathname;try{pathname=new URL(req.url,"http://localhost").pathname;}catch{return send(res,400,{error:"Malformed request URL"});}if(pathname.startsWith("/api/")||pathname==="/health")return api(req,res,pathname);return staticFile(req,res,pathname);});
if(require.main===module)server.listen(PORT,()=>console.log(`Rajiv Teaches running on http://localhost:${server.address().port}`));module.exports={server,COURSES};
