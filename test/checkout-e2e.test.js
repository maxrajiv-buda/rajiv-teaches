"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {once}=require("node:events");
const {spawn,spawnSync}=require("node:child_process");
const {DatabaseSync}=require("node:sqlite");
const {snapshot,verify}=require("../scripts/database-backup.cjs");

test("production startup fails closed without an existing absolute data directory",()=>{
  const env={...process.env,NODE_ENV:"production",PORT:"0",RAJIV_TEACHES_DATA_DIR:""};
  const script=path.join(__dirname,"../server.js");
  for(const invalid of ["","relative-volume",path.join(os.tmpdir(),"missing-volume-"+crypto.randomUUID())]){
    const result=spawnSync(process.execPath,[script],{env:{...env,RAJIV_TEACHES_DATA_DIR:invalid},encoding:"utf8",timeout:5000});
    assert.notEqual(result.status,0);
    assert.doesNotMatch(result.stdout||"",/running on http/);
  }
});

test("synthetic checkout verifies capture atomically, opens authored lessons and restores a fresh service",async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"teaches-checkout-e2e-"));
  const volume=path.join(dir,"volume"),entry=path.join(dir,"server.js");
  fs.copyFileSync(path.join(__dirname,"../server.js"),entry);
  const previous={};
  const fixtureEnv={NODE_ENV:"test",RAJIV_TEACHES_DATA_DIR:volume,RAJIV_TEACHES_CHECKOUT_MODE:"test",RAZORPAY_KEY_ID:"rzp_test_fixture",RAZORPAY_KEY_SECRET:"fixture-checkout-signing",RAZORPAY_WEBHOOK_SECRET:"fixture-webhook-signing"};
  for(const [key,value] of Object.entries(fixtureEnv)){previous[key]=process.env[key];process.env[key]=value;}
  const nativeFetch=global.fetch;
  let calls=0,badOrderResponse=false;
  global.fetch=async (url,options)=>{
    assert.equal(String(url),"https://api.razorpay.com/v1/orders","Only the fake provider request is allowed here");
    assert.equal(options.method,"POST");
    assert.equal(options.redirect,"error");
    const request=JSON.parse(options.body);
    calls++;
    assert.equal(request.currency,"INR");
    assert.ok(Number.isInteger(request.amount));
    return new Response(JSON.stringify({id:"order_fixture"+calls,entity:"order",amount:request.amount+(badOrderResponse?1:0),currency:"INR",receipt:request.receipt,status:"created"}),{status:200,headers:{"Content-Type":"application/json"}});
  };
  let server,child;
  t.after(async()=>{
    if(child&&child.exitCode===null&&child.signalCode===null){child.kill();await once(child,"exit");}
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    global.fetch=nativeFetch;
    for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  ({server}=require(entry));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const root="http://127.0.0.1:"+server.address().port;
  const post=(pathname,val,cookie,extra={})=>nativeFetch(root+pathname,{method:"POST",headers:{"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{}),...extra},body:JSON.stringify(val)});
  const register=async email=>{
    const result=await post("/api/auth/register",{name:"Synthetic learner",email,password:"fixture-password"});
    assert.equal(result.status,201);
    return result.headers.get("set-cookie").split(";")[0];
  };
  const owner=await register("owner@example.invalid"),other=await register("other@example.invalid");
  const dashboard=async cookie=>{
    const result=await nativeFetch(root+"/api/me/dashboard",{headers:{Cookie:cookie}});
    assert.equal(result.status,200);return (await result.json()).enrollments;
  };
  const getLesson=(cookie,n)=>nativeFetch(root+"/api/courses/service_desk/lessons/"+n,{headers:cookie?{Cookie:cookie}:{}});
  assert.equal((await getLesson(null,1)).status,401);
  assert.equal((await getLesson(owner,1)).status,403);
  // Checkout cannot open if any provider credential is absent.
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  assert.equal((await post("/api/orders",{courseId:"service_desk"},owner)).status,503);
  assert.equal(calls,0);
  process.env.RAZORPAY_WEBHOOK_SECRET=fixtureEnv.RAZORPAY_WEBHOOK_SECRET;
  badOrderResponse=true;
  assert.equal((await post("/api/orders",{courseId:"service_desk"},owner)).status,502);
  badOrderResponse=false;
  const ordered=await post("/api/orders",{courseId:"service_desk",amount:1},owner);
  assert.equal(ordered.status,201);
  const order=await ordered.json();
  assert.equal(order.amount,149900,"Server, not learner, owns price");
  const payment="pay_fixture1",check=crypto.createHmac("sha256",fixtureEnv.RAZORPAY_KEY_SECRET).update(order.orderId+"|"+payment).digest("hex");
  const clientVerification={razorpay_payment_id:payment,razorpay_order_id:order.orderId,razorpay_signature:check};
  assert.equal((await post("/api/payments/verify",clientVerification,other)).status,400);
  assert.equal((await post("/api/payments/verify",clientVerification,owner)).status,200);
  assert.deepEqual(await dashboard(owner),[]);
  assert.equal((await post("/api/orders",{courseId:"service_desk"},owner)).status,409);
  const captured={id:payment,entity:"payment",order_id:order.orderId,amount:order.amount,currency:"INR",status:"captured",captured:true,amount_refunded:0};
  const webhook=async(event,entity,extra={})=>{
    const payload={entity:"event",event,payload:{payment:{entity}}};
    const body=JSON.stringify(payload);
    const signature=crypto.createHmac("sha256",fixtureEnv.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");
    return nativeFetch(root+"/api/payments/webhook",{method:"POST",headers:{"Content-Type":"application/json","X-Razorpay-Signature":signature,...extra},body});
  };
  assert.equal((await webhook("payment.captured",captured,{"X-Razorpay-Signature":"é".repeat(64)})).status,400);
  assert.equal((await (await webhook("payment.authorized",captured,{"X-Razorpay-Event":"payment.captured"})).json()).status,"ignored");
  for(const invalid of [{...captured,amount:1},{...captured,currency:"USD"},{...captured,status:"authorized"},{...captured,captured:false}]){
    assert.equal((await webhook("payment.captured",invalid)).status,400);
  }
  assert.deepEqual(await dashboard(owner),[]);
  const accepted=await webhook("payment.captured",captured,{"X-Razorpay-Event-Id":"evt-fixture-a"});
  assert.equal(accepted.status,200);assert.equal((await accepted.json()).status,"ok");
  assert.equal((await(await webhook("payment.captured",captured,{"X-Razorpay-Event-Id":"evt-fixture-b"})).json()).status,"duplicate");
  assert.equal((await post("/api/payments/verify",clientVerification,owner)).status,200);
  assert.equal((await post("/api/orders",{courseId:"service_desk"},owner)).status,409);
  const otherOrder=await(await post("/api/orders",{courseId:"service_desk"},other)).json();
  assert.equal((await webhook("payment.captured",{...captured,order_id:otherOrder.orderId})).status,409);
  assert.deepEqual(await dashboard(other),[]);
  assert.equal((await getLesson(other,1)).status,403);
  assert.equal((await getLesson(owner,13)).status,404);
  for(let i=1;i<=12;i++){
    const page=await getLesson(owner,i);
    assert.equal(page.status,200);
    assert.equal(page.headers.get("cache-control"),"no-store");
    const lesson=await page.json();
    assert.equal(lesson.lessonNumber,i);assert.ok(lesson.title.length>5&&lesson.explanation.length>30&&lesson.practice.length>20);
  }
  assert.equal((await post("/api/courses/service_desk/progress",{lessonNumber:1},owner)).status,201);
  assert.equal((await post("/api/courses/service_desk/bookmarks",{lessonNumber:2,bookmarked:true},owner)).status,200);
  const course=(await dashboard(owner))[0];
  assert.equal(course.paymentStatus,"captured");assert.equal(course.completed,1);assert.equal(course.nextLesson,2);
  assert.deepEqual(course.bookmarks.map(x=>x.lessonNumber),[2]);
  const db=new DatabaseSync(path.join(volume,"rajiv-teaches.sqlite"));
  try{
    assert.equal(db.prepare("SELECT status FROM payments WHERE razorpay_payment_id=?").get(payment).status,"captured");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM enrollments").get().n,1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM webhook_events").get().n,1);
  }finally{db.close();}
  const backup=path.join(dir,"backup.sqlite");await snapshot(path.join(volume,"rajiv-teaches.sqlite"),backup);await verify(backup);
  const restored=path.join(dir,"fresh");fs.mkdirSync(restored);
  fs.copyFileSync(backup,path.join(restored,"rajiv-teaches.sqlite"));
  const env={...process.env,NODE_ENV:"production",RAJIV_TEACHES_DATA_DIR:restored,RAJIV_TEACHES_CHECKOUT_MODE:"disabled",PORT:"0"};
  delete env.RAZORPAY_KEY_ID;delete env.RAZORPAY_KEY_SECRET;delete env.RAZORPAY_WEBHOOK_SECRET;
  child=spawn(process.execPath,[entry],{env,stdio:["ignore","pipe","pipe"]});
  const freshRoot=await new Promise((resolve,reject)=>{
    let out="",err="";
    const timer=setTimeout(()=>reject(Error("Restored service did not start")),8000);
    child.stderr.on("data",chunk=>{err+=chunk;});
    child.stdout.on("data",chunk=>{out+=chunk;const match=out.match(/http:\/\/localhost:(\d+)/);if(match){clearTimeout(timer);resolve("http://127.0.0.1:"+match[1]);}});
    child.once("exit",()=>{clearTimeout(timer);reject(Error("Restored service exited: "+err));});
  });
  const logged=await nativeFetch(freshRoot+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"owner@example.invalid",password:"fixture-password"})});
  assert.equal(logged.status,200);
  const restoredCookie=logged.headers.get("set-cookie").split(";")[0];
  const recovered=await (await nativeFetch(freshRoot+"/api/me/dashboard",{headers:{Cookie:restoredCookie}})).json();
  assert.equal(recovered.enrollments[0].completed,1);
  assert.deepEqual(recovered.enrollments[0].bookmarks.map(x=>x.lessonNumber),[2]);
  assert.equal((await nativeFetch(freshRoot+"/api/courses/service_desk/lessons/2",{headers:{Cookie:restoredCookie}})).status,200);
});
