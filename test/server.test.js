const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, copyFileSync, rmSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

let fixture, volume, server, root;
test.before(async () => {
  fixture = mkdtempSync(join(tmpdir(), "rajiv-teaches-test-"));
  for (const file of ["server.js", "index.html", "brand-mark.svg"]) copyFileSync(join(__dirname, "..", file), join(fixture, file));
  volume=join(fixture,"persistent-fixture");
  const old=process.env.RAJIV_TEACHES_DATA_DIR;
  process.env.RAJIV_TEACHES_DATA_DIR=volume;
  try{({server} = require(join(fixture,"server.js")));}
  finally{if(old===undefined)delete process.env.RAJIV_TEACHES_DATA_DIR;else process.env.RAJIV_TEACHES_DATA_DIR=old;}
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  root = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(fixture, { recursive: true, force: true });
});

test("course catalogue and homepage are available", async () => {
  const [home, courses] = await Promise.all([fetch(`${root}/`), fetch(`${root}/api/courses`)]);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Learn skills that move your career forward/);
  assert.equal(courses.status, 200);
  assert.equal((await courses.json()).service_desk.amount, 149900);
});

test("dashboard selects the first unfinished lesson and stops after completion", async () => {
  const registered = await fetch(`${root}/api/auth/register`, {method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name:"Lesson Fixture",email:"lesson-fixture@example.test",password:"fixture-password"})});
  assert.equal(registered.status,201);
  const {user} = await registered.json();
  const cookie = registered.headers.get("set-cookie").split(";")[0];
  const db = new DatabaseSync(join(volume,"rajiv-teaches.sqlite"));
  try {
    db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,'captured',?)")
      .run(user.id,"soft_skills",new Date().toISOString());
  } finally { db.close(); }
  const complete = async lessonNumber => {
    const response = await fetch(`${root}/api/courses/soft_skills/progress`,{method:"POST",
      headers:{cookie,"Content-Type":"application/json"},body:JSON.stringify({lessonNumber})});
    assert.equal(response.status,201);
  };
  const dashboard = async () => {
    const response = await fetch(`${root}/api/me/dashboard`,{headers:{cookie}});
    assert.equal(response.status,200);
    return (await response.json()).enrollments[0];
  };
  await complete(2);
  assert.equal((await dashboard()).completed,1);
  assert.deepEqual((await dashboard()).completedLessons,[2]);
  assert.equal((await dashboard()).nextLesson,1);
  await complete(1);
  assert.equal((await dashboard()).nextLesson,3);
  assert.deepEqual((await dashboard()).completedLessons,[1,2]);
  for (let lesson=3; lesson<=8; lesson++) await complete(lesson);
  assert.equal((await dashboard()).completed,8);
  assert.equal((await dashboard()).nextLesson,null);
});

test("auth treats an invalid session cookie as signed out", async () => {
  const response = await fetch(root+"/api/auth/me",{headers:{cookie:"rt_session=%ZZ"}});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{user:null});
});

test("validates JSON shape and measures request size in bytes", async () => {
  for(const [body,status,message] of [
    ["[]",400,/JSON object/],
    ["null",400,/JSON object/],
    ["{",400,/valid JSON/],
    [JSON.stringify({name:"é".repeat(9000)}),413,/too large/],
  ]) {
    const response=await fetch(root+"/api/leads",{method:"POST",headers:{"Content-Type":"application/json"},body});
    assert.equal(response.status,status);
    assert.match((await response.json()).error,message);
  }
});

test("rejects coerced lesson numbers and inherited course names", async () => {
  const response=await fetch(root+"/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Strict Fixture",email:"strict-fixture@example.test",password:"fixture-password"})});
  assert.equal(response.status,201);
  const cookie=response.headers.get("set-cookie").split(";")[0];
  for(const [course,lessonNumber] of [["soft_skills","1"],["soft_skills",true],["constructor",1]]) {
    const progress=await fetch(root+"/api/courses/"+course+"/progress",{method:"POST",headers:{cookie,"Content-Type":"application/json"},body:JSON.stringify({lessonNumber})});
    assert.equal(progress.status,400);
  }
});


test("uses the configured persistent volume without creating a default database", () => {
  assert.equal(existsSync(join(volume,"rajiv-teaches.sqlite")),true);
  assert.equal(existsSync(join(fixture,"data","rajiv-teaches.sqlite")),false);
});

test("malformed static paths return 400 without breaking subsequent requests", async () => {
  assert.equal((await fetch(root+"/bad%ZZ")).status, 400);
  assert.equal((await fetch(root+"/health")).status, 200);
});
test("static POST responses advertise GET/HEAD, and HEAD returns no body", async () => {
  const post=await fetch(root+"/",{method:"POST"});
  assert.equal(post.status,405);
  assert.equal(post.headers.get("allow"),"GET, HEAD");
  const head=await fetch(root+"/",{method:"HEAD"});
  assert.equal(head.status,200);
  assert.equal(await head.text(),"");
});
test("unsupported API methods advertise the accepted method", async () => {
  const response=await fetch(root+"/api/auth/login",{method:"DELETE"});
  assert.equal(response.status,405);
  assert.equal(response.headers.get("allow"),"POST");
});
test("session creation prunes expired rows without removing active sessions", async () => {
  const db=new DatabaseSync(join(volume,"rajiv-teaches.sqlite"));
  try {
    // Seed expiry before reload so the time-based cleanup starts fresh.
    const user=db.prepare("SELECT id FROM users LIMIT 1").get();
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run("expired-fixture",user.id,"2000-01-01T00:00:00Z");
    const freshPath=join(fixture,"fresh-server.js");
    copyFileSync(join(fixture,"server.js"),freshPath);
    const previous=process.env.RAJIV_TEACHES_DATA_DIR;
    process.env.RAJIV_TEACHES_DATA_DIR=volume;
    let fresh;
    try{fresh=require(freshPath).server;}
    finally{if(previous===undefined)delete process.env.RAJIV_TEACHES_DATA_DIR;else process.env.RAJIV_TEACHES_DATA_DIR=previous;}
    await new Promise(resolve=>fresh.listen(0,"127.0.0.1",resolve));
    try{
      const response=await fetch("http://127.0.0.1:"+fresh.address().port+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"lesson-fixture@example.test",password:"fixture-password"})});
      assert.equal(response.status,200);
    }finally{await new Promise(resolve=>fresh.close(resolve));}
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_hash='expired-fixture'").get().n,0);
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n>0);
  }finally{db.close();}
});

test("the first-party brand emblem is served as SVG and appears in the student entry point",async()=>{
 const [page,mark]=await Promise.all([fetch(root+"/"),fetch(root+"/brand-mark.svg")]);
 assert.match(await page.text(),/class="brand-mark" src="brand-mark.svg"/);
 assert.equal(mark.status,200);
 assert.match(mark.headers.get("content-type"),/^image\/svg\+xml/);
 assert.match(await mark.text(),/viewBox="0 0 64 64"/);
});
test("the learner charter is reachable from the entry point and sets expectations honestly",async()=>{
 const html=await (await fetch(root+"/")).text();
 assert.match(html,/<a href="#about">Why we teach<\/a>/);
 const charter=html.match(/<section id="about"[\s\S]*?<\/section>/)?.[0];
 assert.ok(charter);assert.match(charter,/Our promise/);
 for(const value of ["Practise before performing","Make questions welcome","Show progress honestly"]){assert.ok(charter.includes(value));}
 assert.match(charter,/not proof of mastery or a guarantee of a job/);
 assert.equal((charter.match(/<li>/g)||[]).length,3);
});
test("a verified backup boots a fresh service and restores learner login and progress", async () => {
  const {snapshot, verify}=require("../scripts/database-backup.cjs");
  const email="recovery-rehearsal@example.test", password="offline-fixture-password";
  const headers={"Content-Type":"application/json"};
  const registered=await fetch(root+"/api/auth/register",{method:"POST",headers,
    body:JSON.stringify({name:"Recovery Fixture",email,password})});
  assert.equal(registered.status,201);
  const {user}=await registered.json();
  const cookie=registered.headers.get("set-cookie").split(";")[0];
  const source=join(volume,"rajiv-teaches.sqlite"), db=new DatabaseSync(source);
  try { db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,'captured',?)")
    .run(user.id,"soft_skills",new Date().toISOString()); }
  finally { db.close(); }
  assert.equal((await fetch(root+"/api/courses/soft_skills/progress",{method:"POST",headers:{...headers,cookie},
    body:JSON.stringify({lessonNumber:1})})).status,201);

  const output=join(fixture,"rehearsal.sqlite");
  await snapshot(source,output);
  await verify(output);
  const restoredDir=mkdtempSync(join(fixture,"restore-"));
  copyFileSync(output,join(restoredDir,"rajiv-teaches.sqlite"));
  const uniqueModule=join(restoredDir,"server.js");
  copyFileSync(join(fixture,"server.js"),uniqueModule);
  const old=process.env.RAJIV_TEACHES_DATA_DIR;
  process.env.RAJIV_TEACHES_DATA_DIR=restoredDir;
  let restored;
  try { ({server:restored}=require(uniqueModule)); }
  finally { if(old===undefined)delete process.env.RAJIV_TEACHES_DATA_DIR;
    else process.env.RAJIV_TEACHES_DATA_DIR=old; }
  await new Promise(resolve=>restored.listen(0,"127.0.0.1",resolve));
  try {
    const restoredRoot="http://127.0.0.1:"+restored.address().port;
    const login=await fetch(restoredRoot+"/api/auth/login",{method:"POST",headers,body:JSON.stringify({email,password})});
    assert.equal(login.status,200);
    const recovered=await fetch(restoredRoot+"/api/me/dashboard",{headers:{cookie:login.headers.get("set-cookie").split(";")[0]}});
    assert.equal(recovered.status,200);
    const row=(await recovered.json()).enrollments.find(x=>x.course_id==="soft_skills"||x.courseId==="soft_skills");
    assert.ok(row);
    assert.equal(row.completed,1);
    assert.equal(row.nextLesson,2);
  } finally { await new Promise(resolve=>restored.close(resolve)); }
});

test("a learner can reverse only their own completion and enrolment stays intact",async()=>{
 const headers={"Content-Type":"application/json"};
 const register=async name=>fetch(root+"/api/auth/register",{method:"POST",headers,
   body:JSON.stringify({name,email:name+"@example.test",password:"fixture-password"})});
 const owner=await register("progress-owner"), other=await register("progress-other");
 const {user}=await owner.json();
 const cookie=x=>x.headers.get("set-cookie").split(";")[0];
 const db=new DatabaseSync(join(volume,"rajiv-teaches.sqlite"));
 try {db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,'captured',?)")
       .run(user.id,"soft_skills",new Date().toISOString());}
 finally{db.close();}
 const mark=(holder,payload)=>fetch(root+"/api/courses/soft_skills/progress",{method:"POST",
   headers:{...headers,cookie:cookie(holder)},body:JSON.stringify(payload)});
 assert.equal((await mark(owner,{lessonNumber:1})).status,201);
 assert.equal((await mark(other,{lessonNumber:1,completed:false})).status,403);
 assert.equal((await mark(owner,{lessonNumber:1,completed:"false"})).status,400);
 assert.equal((await mark(owner,{lessonNumber:1,completed:false})).status,200);
 assert.equal((await mark(owner,{lessonNumber:1,completed:false})).status,200);
 const result=await (await fetch(root+"/api/me/dashboard",{headers:{cookie:cookie(owner)}})).json();
 const course=result.enrollments.find(row=>row.courseId==="soft_skills");
 assert.deepEqual(course.completedLessons,[]);
 assert.equal(course.lastCompletedAt,null);
 assert.equal(course.nextLesson,1);
 assert.equal(course.paymentStatus,"captured");
});

test("lesson bookmarks persist independently of completion and reject duplicate, unauthorized and invalid changes", async () => {
  async function learner(name,captured) {
    const res=await fetch(`${root}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({name,email:`${name}@example.test`,password:"synthetic-password"})});
    assert.equal(res.status,201);
    const {user}=await res.json();
    if(captured!==null){
      const db=new DatabaseSync(join(volume,"rajiv-teaches.sqlite"));
      try{db.prepare("INSERT INTO enrollments(user_id,course_id,payment_status,enrolled_at) VALUES(?,?,?,?)").run(user.id,"japanese",captured?"captured":"pending",new Date().toISOString());}
      finally{db.close();}
    }
    return {user,cookie:res.headers.get("set-cookie").split(";")[0]};
  }
  const [first,other,pending,notEnrolled]=await Promise.all([learner("bookmarks1",true),learner("bookmarks2",true),learner("bookmarks3",false),learner("bookmarks4",null)]);
  const update=(cookie,lessonNumber,bookmarked,contentType="application/json")=>fetch(`${root}/api/courses/japanese/bookmarks`,{
    method:"POST",headers:{"Content-Type":contentType,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({lessonNumber,bookmarked})
  });
  const read=cookie=>fetch(`${root}/api/me/dashboard`,{headers:{Cookie:cookie}});
  assert.equal((await update(null,2,true)).status,401);
  assert.equal((await update(pending.cookie,2,true)).status,403);
  assert.equal((await update(notEnrolled.cookie,2,true)).status,403);
  assert.equal((await update(first.cookie,"2",true)).status,400);
  assert.equal((await update(first.cookie,11,true)).status,400);
  assert.equal((await update(first.cookie,2,"true")).status,400);
  assert.equal((await update(first.cookie,2,true,"text/plain")).status,415);
  const one=await update(first.cookie,2,true);
  assert.equal(one.status,200);
  assert.equal(one.headers.get("cache-control"),"no-store");
  const saved=await one.json();
  assert.equal(saved.bookmarked,true);
  assert.ok(Date.parse(saved.savedAt)>0);
  assert.deepEqual(await (await update(first.cookie,2,true)).json(),saved);
  await update(other.cookie,2,false);
  const login=await fetch(`${root}/api/auth/login`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"bookmarks1@example.test",password:"synthetic-password"})});
  const newCookie=login.headers.get("set-cookie").split(";")[0];
  const enrollment=(await (await read(newCookie)).json()).enrollments[0];
  assert.deepEqual(enrollment.bookmarks,[{lessonNumber:2,savedAt:saved.savedAt}]);
  assert.deepEqual(enrollment.completedLessons,[]);
  assert.deepEqual((await (await read(other.cookie)).json()).enrollments[0].bookmarks,[]);
  await update(first.cookie,2,false);
  assert.deepEqual((await (await read(newCookie)).json()).enrollments[0].bookmarks,[]);
});
