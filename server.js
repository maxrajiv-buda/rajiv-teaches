"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const EXPIRED_SESSION_CLEANUP_INTERVAL=60_000;
let lastSessionCleanup=0;
const ROOT = __dirname, DATA_DIRECTORY = path.resolve(process.env.RAJIV_TEACHES_DATA_DIR || path.join(ROOT, "data")), PORT = Number(process.env.PORT || 3000), SESSION_DAYS = 14;
const PUBLIC_FILES = new Set(["index.html", "styles.css", "app.js", "brand-mark.svg"]);
const COURSES = { service_desk: { title: "IT Service Desk Mastery", amount: 149900, lessons: 12 }, japanese: { title: "Japanese for Beginners", amount: 99900, lessons: 10 }, soft_skills: { title: "Soft Skills for Professionals", amount: 79900, lessons: 8 } };
const MIME_TYPES = { ".svg": "image/svg+xml", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
fs.mkdirSync(DATA_DIRECTORY, { recursive: true });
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
function paymentConfigured(){return Boolean(process.env.RAZORPAY_KEY_ID&&process.env.RAZORPAY_KEY_SECRET);}
async function createRazorpayOrder(receipt,amount){const credentials=Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");const response=await fetch("https://api.razorpay.com/v1/orders",{method:"POST",headers:{Authorization:`Basic ${credentials}`,"Content-Type":"application/json"},body:JSON.stringify({amount,currency:"INR",receipt,notes:{product:"Rajiv Teaches course"}})});if(!response.ok)throw Error("Payment provider could not create an order");return response.json();}
function captureOrder(orderId,paymentId){const order=db.prepare("SELECT * FROM orders WHERE razorpay_order_id=?").get(orderId);if(!order)return;db.prepare("UPDATE orders SET status='captured' WHERE id=?").run(order.id);db.prepare("INSERT OR IGNORE INTO payments(razorpay_payment_id,razorpay_order_id,status,created_at) VALUES(?,?,?,?)").run(paymentId,orderId,"captured",now());db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,?,?) ON CONFLICT(user_id,course_id) DO UPDATE SET payment_status='captured'").run(order.user_id,order.course_id,"captured",now());}
async function api(req,res,pathname){try{
  if(req.method==="GET"&&pathname==="/api/courses")return send(res,200,COURSES);if(req.method==="GET"&&pathname==="/health")return send(res,200,{status:"ok"});if(req.method==="GET"&&pathname==="/api/auth/me")return send(res,200,{user:userFor(req)});if(req.method==="GET"&&pathname==="/api/me/dashboard")return send(res,200,dashboard(requireUser(req)));if(req.method!=="POST")return send(res,405,{error:"Method not allowed"},undefined,{Allow:"POST"});
  if(pathname==="/api/payments/webhook"){const body=await readBody(req),signature=req.headers["x-razorpay-signature"],expected=crypto.createHmac("sha256",process.env.RAZORPAY_WEBHOOK_SECRET||"").update(body).digest("hex");if(!process.env.RAZORPAY_WEBHOOK_SECRET||typeof signature!=="string"||signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(signature)))return send(res,400,{error:"Invalid webhook signature"});const eventId=req.headers["x-razorpay-event-id"]||hash(body);if(db.prepare("SELECT 1 FROM webhook_events WHERE event_id=?").get(eventId))return send(res,200,{status:"duplicate"});const payload=JSON.parse(body),eventType=req.headers["x-razorpay-event"]||"unknown";db.prepare("INSERT INTO webhook_events(event_id,event_type,received_at) VALUES(?,?,?)").run(eventId,eventType,now());if(eventType==="payment.captured")captureOrder(payload.payload.payment.entity.order_id,payload.payload.payment.entity.id);return send(res,200,{status:"ok"});}
  const payload=await readJson(req);
  if(pathname==="/api/auth/register"){const p=person(payload,true);if(db.prepare("SELECT 1 FROM users WHERE email=?").get(p.email))return send(res,409,{error:"An account with this email already exists"});const result=db.prepare("INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)").run(p.name,p.email,hashPassword(p.password),now());const user={id:Number(result.lastInsertRowid),name:p.name,email:p.email};return send(res,201,{user},undefined,{"Set-Cookie":session(user.id)});}
  if(pathname==="/api/auth/login"){const email=clean(payload.email,"Email",{required:true,max:254}).toLowerCase(),password=clean(payload.password,"Password",{required:true,max:200}),row=db.prepare("SELECT * FROM users WHERE email=?").get(email);if(!row||!validPassword(password,row.password_hash))return send(res,401,{error:"Invalid email or password"});const user={id:Number(row.id),name:row.name,email:row.email};return send(res,200,{user},undefined,{"Set-Cookie":session(user.id)});}
  if(pathname==="/api/auth/logout"){const token=getCookie(req,"rt_session");if(token)db.prepare("DELETE FROM sessions WHERE token_hash=?").run(hash(token));return send(res,200,{status:"ok"},undefined,{"Set-Cookie":"rt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"});}
  if(pathname==="/api/leads"){const p=person(payload),course=clean(payload.course,"Course",{max:100}),message=clean(payload.message,"Message",{max:1000});db.prepare("INSERT INTO leads(name,email,phone,course,message,created_at) VALUES(?,?,?,?,?,?)").run(p.name,p.email,p.phone,course,message,now());return send(res,201,{message:"Thanks — your enquiry has been received."});}
  if(pathname==="/api/orders"){const user=requireUser(req);if(!paymentConfigured())return send(res,503,{error:"Payments are not configured yet. Please contact us to enrol."});const course=getCourse(payload.courseId);if(!course)return send(res,400,{error:"Select a valid course"});const receipt=`rt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,order=await createRazorpayOrder(receipt,course.amount);db.prepare("INSERT INTO orders(receipt,user_id,course_id,amount,razorpay_order_id,status,created_at) VALUES(?,?,?,?,?,'created',?)").run(receipt,user.id,payload.courseId,course.amount,order.id,now());return send(res,201,{orderId:order.id,amount:course.amount,currency:"INR",keyId:process.env.RAZORPAY_KEY_ID,course:course.title,prefill:{name:user.name,email:user.email}});}
  if(pathname==="/api/payments/verify"){const user=requireUser(req),paymentId=clean(payload.razorpay_payment_id,"Payment ID",{required:true,max:100}),orderId=clean(payload.razorpay_order_id,"Order ID",{required:true,max:100}),signature=clean(payload.razorpay_signature,"Signature",{required:true,max:200}),order=db.prepare("SELECT * FROM orders WHERE razorpay_order_id=? AND user_id=?").get(orderId,user.id);if(!order)return send(res,400,{error:"Unknown payment order"});const expected=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET||"").update(`${order.razorpay_order_id}|${paymentId}`).digest("hex");if(!process.env.RAZORPAY_KEY_SECRET||signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(signature)))return send(res,400,{error:"Payment verification failed"});db.prepare("INSERT OR IGNORE INTO payments(razorpay_payment_id,razorpay_order_id,status,created_at) VALUES(?,?,?,?)").run(paymentId,order.razorpay_order_id,"verified",now());return send(res,200,{message:"Payment verified. Course access activates after payment capture."});}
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
async function staticFile(req,res,pathname){if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,"Method not allowed","text/plain; charset=utf-8",{Allow:"GET, HEAD"});let requested;try{requested=pathname==="/"?"index.html":decodeURIComponent(pathname).replace(/^\/+/,"");}catch{return send(res,400,"Malformed path","text/plain; charset=utf-8");}if(!PUBLIC_FILES.has(requested))return send(res,404,"Not found","text/plain; charset=utf-8");const filePath=path.resolve(ROOT,requested);try{const stat=await fsp.stat(filePath);if(!stat.isFile())throw Error();res.writeHead(200,{"Content-Type":MIME_TYPES[path.extname(filePath)]||"application/octet-stream","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com"});if(req.method==="HEAD")return res.end();fs.createReadStream(filePath).on("error",()=>res.destroy()).pipe(res);}catch{send(res,404,"Not found","text/plain; charset=utf-8");}}
const server=http.createServer(async(req,res)=>{let pathname;try{pathname=new URL(req.url,"http://localhost").pathname;}catch{return send(res,400,{error:"Malformed request URL"});}if(pathname.startsWith("/api/")||pathname==="/health")return api(req,res,pathname);return staticFile(req,res,pathname);});
if(require.main===module)server.listen(PORT,()=>console.log(`Rajiv Teaches running on http://localhost:${PORT}`));module.exports={server,COURSES};
