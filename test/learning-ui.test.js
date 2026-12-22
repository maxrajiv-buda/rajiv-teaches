const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.join(__dirname,"..");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const js=fs.readFileSync(path.join(root,"app.js"),"utf8");
function fixture(fetch, globals={}){
 const events=new Map(), elements=new Map();
 const element=(key)=>{
  if(elements.has(key))return elements.get(key);
  const attrs=new Map();
  const n={classList:{toggle(){}},addEventListener(type,fn){events.set(key+type,fn);},querySelector(selector){return element(key+selector);}, querySelectorAll(){return [];}, getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),replaceChildren(){this.cleared=true;},focus(){this.focused=true;},reset(){}, elements:{namedItem:name=>element(key+name)}};
  elements.set(key,n);return n;
 };
 const context=vm.createContext({...globals,fetch,document:{querySelector:element,querySelectorAll:()=>[]},FormData:class { *[Symbol.iterator](){} }});
 vm.runInContext(js,context);
 return {events,element,context};
}
const json=data=>({ok:true,headers:{get:()=>"application/json"},json:async()=>data});
test("signup switches native password rules without blocking returning students",()=>{
 const f=fixture(async()=>json({user:null}));
 assert.match(html,/<form id="account-form"><label id="signup-name" hidden>/);
 const toggle=f.events.get("#account-toggleclick");
 toggle();assert.equal(f.element("#account-formpassword").minLength,10);
 toggle();assert.equal(f.element("#account-formpassword").minLength,0);
});
test("enquiry double submission makes one request and unlocks",async()=>{
 let send;
 let calls=0;
 const f=fixture(async url=>url==="/api/leads"?(calls++,new Promise(r=>{send=r;})):json({user:null}));
 const form=f.element("#contact-form"), submit=f.events.get("#contact-formsubmit");
 const event={preventDefault(){},currentTarget:form};
 const first=submit(event);await submit(event);
 assert.equal(calls,1);assert.equal(form.querySelector("[type=submit]").disabled,true);
 send(json({message:"Received"}));await first;assert.equal(form.querySelector("[type=submit]").disabled,false);
});
test("static copy and offline network produce actionable messages",async()=>{
 const staticCopy=fixture(async()=>({headers:{get:()=>"text/html"}}));
 await assert.rejects(vm.runInContext('request("/api/courses")',staticCopy.context),/unavailable on this copy/);
 const offline=fixture(async()=>{throw Error("network");});
 await assert.rejects(vm.runInContext('request("/api/courses")',offline.context),/Check your connection/);
});
test("dashboard cards expose progress, and sign-out clears the private DOM",async()=>{
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):url==="/api/me/dashboard"?json({enrollments:[{courseId:"one",title:"Course",lessons:4,completed:2,nextLesson:3}]}):json({status:"ok"}));
 await new Promise(setImmediate);
 await vm.runInContext("loadDashboard()",f.context);
 assert.match(f.element("#dashboard-content").innerHTML,/role="progressbar".*aria-valuenow="2"/);
 await f.events.get("#sign-outclick")({currentTarget:f.element("#sign-out")});
 assert.equal(f.element("#dashboard").hidden,true);
 assert.equal(f.element("#dashboard-content").cleared,true);
 assert.equal(f.element("#account-button").focused,true);
});

test("missing checkout script does not create a payment order",async()=>{
 let orders=0;
 const f=fixture(async url=>{if(url==="/api/orders")orders++;return json({user:null});});
 await f.events.get("#enrol-formsubmit")({preventDefault(){}});
 assert.equal(orders,0);assert.match(f.element("#enrol-form.form-status").textContent,/did not load/);
});
test("checkout creates one order until dismissal and locks verified orders",async()=>{
 let orders=0, options;
 class Razorpay {constructor(config){options=config;} on(){} open(){}}
 const f=fixture(async url=>{if(url==="/api/orders")orders++;return json({orderId:"fixture",message:"Waiting for capture"});},{Razorpay});
 const form=f.element("#enrol-form");form.courseId={value:"one"};
 const submit=f.events.get("#enrol-formsubmit");
 await submit({preventDefault(){}});await submit({preventDefault(){}});
 assert.equal(orders,1);
 options.modal.ondismiss();assert.equal(form.querySelector("[type=submit]").disabled,false);
 await submit({preventDefault(){}});await options.handler({});options.modal.ondismiss();
 assert.equal(form.querySelector("[type=submit]").disabled,true);
 assert.match(f.element("#enrol-form.form-status").textContent,/Waiting for capture/);
});
test("checkout reflects saved identity and never collects the unused phone",()=>{
 const form=html.match(/<form id="enrol-form"[\s\S]+?<\/form>/)[0];
 assert.match(form,/name="name" readonly/);assert.match(form,/name="email" type="email" readonly/);assert.doesNotMatch(form,/name="phone"/);
});
test("student can search, filter, reset and refresh enrolled courses",async()=>{
 let enrolled=[{courseId:"one",title:"Japanese",lessons:4,completed:2,nextLesson:3},{courseId:"two",title:"Support",lessons:2,completed:2,nextLesson:null}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):json({enrollments:enrolled}));
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content"), search=f.element("#dashboard-search"), filter=f.element("#dashboard-filter");
 search.value=" japanese ";f.events.get("#dashboard-searchinput")();
 assert.match(content.innerHTML,/Japanese/);assert.doesNotMatch(content.innerHTML,/Support/);
 assert.equal(f.element("#dashboard-count").textContent,"1 of 2 courses shown");
 filter.value="completed";f.events.get("#dashboard-filterchange")();assert.match(content.innerHTML,/No courses match/);
 f.events.get("#dashboard-clearclick")();assert.match(content.innerHTML,/Support/);assert.equal(search.focused,true);
 enrolled=[{courseId:"three",title:"Career",lessons:3,completed:0,nextLesson:1}];
 await f.events.get("#dashboard-refreshclick")({currentTarget:f.element("#dashboard-refresh")});assert.match(content.innerHTML,/Career/);
});
test("lesson roadmap distinguishes next, completed and later lessons without claiming mastery",async()=>{
 const fixtureCourses=[{courseId:"one",title:"Course",lessons:4,completed:2,completedLessons:[1,3],nextLesson:2}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):json({enrollments:fixtureCourses}));
 await new Promise(setImmediate);
 await vm.runInContext("loadDashboard()",f.context);
 const rendered=f.element("#dashboard-content").innerHTML;
 assert.match(rendered,/<summary>Lesson roadmap<\/summary>/);
 assert.match(rendered,/Lesson 1 · Completed/);
 assert.match(rendered,/<li aria-current="step"[^>]*>Lesson 2 · Next up/);
 assert.match(rendered,/Lesson 3 · Completed/);
 assert.match(rendered,/Lesson 4 · Not yet completed/);
 assert.match(rendered,/not a mastery score/);
});

test("course lookup ignores accents and preserves the last good dashboard on invalid data",async()=>{
 let snapshot={enrollments:[{courseId:"one",title:"Résumé practice",lessons:4,completed:0,nextLesson:1}]};
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):json(snapshot));
 await new Promise(setImmediate);
 await vm.runInContext("loadDashboard()",f.context);
 f.element("#dashboard-search").value="resume";
 f.events.get("#dashboard-searchinput")();
 const state=f.element("#dashboard-content").innerHTML;
 assert.match(state,/Résumé practice/);
 snapshot={enrollments:[{title:5}]};
 await assert.rejects(vm.runInContext("loadDashboard()",f.context),/Course progress could not be read/);
 assert.equal(f.element("#dashboard-content").innerHTML,state);
});
test("invalid JSON receives a practical retry message",async()=>{
 const f=fixture(async()=>({ok:true,headers:{get:()=>"application/json"},json:async()=>{throw new SyntaxError("fixture private parser text");}}));
 await assert.rejects(vm.runInContext('request("/api/courses")',f.context),/unreadable response/);
});
test("open roadmap survives a dashboard re-render and only its own course is locked",async()=>{
 const courses=[{courseId:"one",title:"One",lessons:2,completed:0,completedLessons:[],nextLesson:1},
  {courseId:"two",title:"Two",lessons:2,completed:0,completedLessons:[],nextLesson:1}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):json({enrollments:courses}));
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content");
 content.querySelectorAll=selector=>selector==="details[data-roadmap][open]"?[{dataset:{roadmap:"one"}}]:[];
 vm.runInContext('savingCourses.add("one");renderDashboard()',f.context);
 assert.match(content.innerHTML,/data-roadmap="one" open/);
 assert.doesNotMatch(content.innerHTML,/data-roadmap="two" open/);
 assert.match(content.innerHTML,/data-course="one" data-lesson="1" disabled/);
 assert.doesNotMatch(content.innerHTML,/data-course="two" data-lesson="1" disabled/);
});
test("old startup account data cannot override an explicit login",async()=>{
 let finishInitial;
 const f=fixture(async url=>url==="/api/auth/me"?new Promise(r=>{finishInitial=r;}):
  url==="/api/auth/login"?json({user:{name:"New Account"}}):json({enrollments:[]}));
 f.element("#account-dialog").close=()=>{};
 await f.events.get("#account-formsubmit")({preventDefault(){}});
 finishInitial(json({user:{name:"Old Account"}}));await new Promise(setImmediate);
 assert.equal(f.element("#account-button").textContent,"Hi, New");
});

test("late refresh errors cannot replace a newer successful dashboard",async()=>{
 let rejectOld, delay=false;const account={name:"Student"};
 const data={enrollments:[{courseId:"one",title:"One",lessons:2,completed:0,nextLesson:1}]};
 const f=fixture(async url=>url==="/api/auth/me"?json({user:account}):
  delay?(delay=false,new Promise((_,reject)=>{rejectOld=reject;})):json(data));
 await new Promise(setImmediate);
 delay=true;
 const old=vm.runInContext("loadDashboard()",f.context);
 assert.equal(await vm.runInContext("loadDashboard()",f.context),true);
 rejectOld(Error("offline"));
 assert.equal(await old,false);
});
test("a saved lesson is not reported as failed merely because refresh fails",async()=>{
 let submissions=0, disconnected=false;
 const row={courseId:"one",title:"One",lessons:2,completed:0,nextLesson:1};
 const f=fixture(async url=>{
  if(url==="/api/auth/me")return json({user:{name:"Student"}});
  if(url.includes("/progress")){submissions++;disconnected=true;return json({status:"completed"});}
  if(disconnected)throw Error("refresh failed");
  return json({enrollments:[row]});
 });
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content"), button={dataset:{course:"one",lesson:"1"},
  disabled:false,addEventListener(_,fn){this.click=fn;}};
 content.querySelectorAll=selector=>selector==="[data-lesson]"?[button]:[];
 vm.runInContext("renderDashboard()",f.context);
 const saved=button.click();
 await button.click();
 await saved;
 assert.equal(submissions,1);
 assert.match(f.element("#dashboard-status").textContent,/Lesson 1 saved. Refresh/);
 assert.equal(button.disabled,false);
});

test("keyboard focus moves to the next lesson after the previous button is replaced",async()=>{
 const row={courseId:"one",title:"One",lessons:2,completed:0,completedLessons:[],nextLesson:1};
 const f=fixture(async url=>{
  if(url==="/api/auth/me")return json({user:{name:"Student"}});
  if(url.includes("/progress")){row.completed=1;row.completedLessons=[1];row.nextLesson=2;return json({});}
  return json({enrollments:[row]});
 });
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content"), former={dataset:{course:"one",lesson:"1"},
  disabled:false,addEventListener(_,fn){this.click=fn;}};
 const next={dataset:{course:"one",lesson:"2"},disabled:true,addEventListener(){},focus(){this.focused=true;}};
 content.querySelectorAll=selector=>{
  if(selector!=="[data-lesson]")return [];
  if(row.completed===1){vm.runInContext("document.activeElement=document.body",f.context);return [next];}
  return [former];
 };
 f.context.lessonButton=former;
 vm.runInContext("document.activeElement=lessonButton;renderDashboard()",f.context);
 await former.click();
 assert.equal(next.focused,true);
 assert.equal(next.disabled,false);
});

test("a direct course link focuses only an enrolled course and is cleared on sign-out",async()=>{
 const location={hash:"#course-soft_skills",pathname:"/learning",search:"?view=me"};
 const urlChanges=[];
 const auth={user:{name:"Learner"}};
 const f=fixture(async url=>url==="/api/auth/me"?json(auth):url==="/api/auth/logout"?json({}):
  json({enrollments:[{courseId:"soft_skills",title:"Soft Skills",lessons:8,completed:1,nextLesson:2,completedLessons:[1]}]}),
  {location,history:{replaceState(_state,_title,url){urlChanges.push(url);location.hash="";}}});
 f.context.document.getElementById=id=>f.element(id);
 await new Promise(setImmediate);
 assert.match(f.element("#dashboard-content").innerHTML,/href="#course-soft_skills"/);
 assert.equal(f.element("course-soft_skills").focused,true);
 location.hash="#course-japanese";
 vm.runInContext("applyCourseLink()",f.context);
 assert.notEqual(f.element("course-japanese").focused,true);
 location.hash="#course-%3Cscript%3E";
 vm.runInContext("applyCourseLink()",f.context);
 assert.notEqual(f.element("course-%3Cscript%3E").focused,true);
 location.hash="#course-soft_skills";
 await f.events.get("#sign-outclick")({currentTarget:f.element("#sign-out")});
 assert.deepEqual(urlChanges,["/learning?view=me"]);
 assert.equal(f.element("#dashboard").hidden,true);
 assert.equal(f.element("#dashboard-content").cleared,true);
});

test("progress sorting and filters never change the overall lesson summary",async()=>{
 const courses=[{courseId:"zero",title:"Alpha",lessons:4,completed:0,nextLesson:1},
 {courseId:"one",title:"Beta",lessons:4,completed:3,nextLesson:4},
 {courseId:"done",title:"Gamma",lessons:2,completed:2,nextLesson:null}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Learner"}}):json({enrollments:courses}));
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content");
 f.element("#dashboard-order").value="progress";
 f.events.get("#dashboard-orderchange")();
 assert.match(content.innerHTML,/Gamma.*Beta.*Alpha/);
 f.element("#dashboard-filter").value="unstarted";
 f.events.get("#dashboard-filterchange")();
 assert.match(content.innerHTML,/>Alpha</);
 assert.doesNotMatch(content.innerHTML,/>Beta<|>Gamma</);
 assert.equal(f.element("#dashboard-overview").textContent,"5 of 10 lessons complete across 3 courses; 1 finished.");
 f.element("#dashboard-filter").value="active";
 f.events.get("#dashboard-filterchange")();
 assert.match(content.innerHTML,/>Beta</);
 assert.doesNotMatch(content.innerHTML,/>Alpha<|>Gamma</);
});
test("an undo control requires confirmation before asking the server",async()=>{
 const row={courseId:"one",title:"One",lessons:2,completed:1,completedLessons:[1],nextLesson:2};
 let allow=false,writes=[];
 const f=fixture(async (url,options)=>url==="/api/auth/me"?json({user:{name:"Learner"}}):
  url.includes("/progress")?(writes.push(JSON.parse(options.body)),json({status:"not_completed"})):json({enrollments:[row]}),
  {confirm:()=>allow});
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content");
 assert.match(content.innerHTML,/Undo completion of lesson 1/);
 const button={dataset:{course:"one",lesson:"1",undo:"true"},disabled:false,
  addEventListener(_,fn){this.click=fn;}};
 content.querySelectorAll=selector=>selector==="[data-lesson]"?[button]:[];
 vm.runInContext("renderDashboard()",f.context);
 await button.click();assert.equal(writes.length,0);
 allow=true;await button.click();
 assert.deepEqual(writes,[{lessonNumber:1,completed:false}]);
});

test("resume prioritizes the most recently studied eligible course even while filtering",async()=>{
 const courses=[
  {courseId:"service_desk",title:"Support",lessons:3,completed:1,nextLesson:2,paymentStatus:"captured",lastCompletedAt:"2026-12-19T10:00:00Z"},
  {courseId:"soft_skills",title:"Soft Skills",lessons:3,completed:2,nextLesson:3,paymentStatus:"captured",lastCompletedAt:"2026-12-20T10:00:00Z"},
  {courseId:"japanese",title:"Japanese",lessons:3,completed:3,nextLesson:null,paymentStatus:"captured",lastCompletedAt:"2026-12-21T10:00:00Z"}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Learner"}}):json({enrollments:courses}));
 await new Promise(setImmediate);
 assert.match(f.element("#dashboard-resume").innerHTML,/Resume Soft Skills · lesson 3/);
 assert.match(f.element("#dashboard-content").innerHTML,/Last completed activity:/);
 f.element("#dashboard-search").value="Japanese";
 f.events.get("#dashboard-searchinput")();
 assert.match(f.element("#dashboard-resume").innerHTML,/Resume Soft Skills · lesson 3/);
});

test("course pagination resets on search and reports its boundary",async()=>{
 const courses=Array.from({length:7},(_,i)=>({courseId:"item"+i,title:"Subject "+i,lessons:3,completed:0,nextLesson:1}));
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Learner"}}):json({enrollments:courses}));
 await new Promise(setImmediate);
 assert.equal(f.element("#dashboard-page-label").textContent,"Page 1 of 2");
 assert.equal(f.element("#dashboard-prev").disabled,true);
 assert.doesNotMatch(f.element("#dashboard-content").innerHTML,/Subject 6/);
 f.events.get("#dashboard-nextclick")();
 assert.match(f.element("#dashboard-content").innerHTML,/Subject 6/);
 assert.equal(f.element("#dashboard-next").disabled,true);
 f.element("#dashboard-search").value="Subject 0";
 f.events.get("#dashboard-searchinput")();
 assert.match(f.element("#dashboard-content").innerHTML,/Subject 0/);
 assert.equal(f.element("#dashboard-pager").hidden,true);
});
test("validated filter preferences are portable, neither search nor preferences survive logout",async()=>{
 const location={pathname:"/learn",search:"?outside=1&course_status=unstarted&course_order=bogus",hash:""};
 const urls=[];
 const history={replaceState(_state,_title,url){urls.push(url);location.search=url.split("?")[1]?"?"+url.split("?")[1]:"";}};
 const courses=[{courseId:"a",title:"Alpha",lessons:3,completed:0,nextLesson:1}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Learner"}}):json({enrollments:courses}),{location,history,URLSearchParams});
 await new Promise(setImmediate);
 assert.equal(f.element("#dashboard-filter").value,"unstarted");
 assert.equal(f.element("#dashboard-order").value,undefined);
 f.element("#dashboard-order").value="title";
 f.element("#dashboard-search").value="private learner search";
 f.events.get("#dashboard-orderchange")();
 assert.equal(urls.at(-1),"/learn?outside=1&course_status=unstarted&course_order=title");
 await f.events.get("#sign-outclick")({currentTarget:f.element("#sign-out")});
 assert.equal(urls.at(-1),"/learn?outside=1");
 assert.equal(f.element("#dashboard-search").value,"");
});
test("roadmap filter reports empty results and next-jump reopens the remaining view",async()=>{
 const courses=[{courseId:"one",title:"Course",lessons:3,completed:0,nextLesson:1,completedLessons:[]}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Learner"}}):json({enrollments:courses}));
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content"), target={focus(){this.focused=true;}};
 const roadmap={dataset:{roadmap:"one"},open:false,querySelector:()=>target};
 const input={dataset:{roadmapView:"one"},value:"finished",addEventListener(_,fn){this.change=fn;},focus(){}};
 const jump={dataset:{jump:"one"},addEventListener(_,fn){this.click=fn;}};
 content.querySelectorAll=selector=>selector==="[data-roadmap-view]"?[input]:selector==="[data-jump]"?[jump]:selector==="[data-roadmap]"?[roadmap]:[];
 vm.runInContext("renderDashboard()",f.context);
 input.change();
 assert.match(content.innerHTML,/No lessons match this roadmap filter/);
 jump.click();
 assert.match(content.innerHTML,/3 of 3 lessons shown/);
 assert.equal(roadmap.open,true);
 assert.equal(target.focused,true);
});

test("private saved lessons have counts, dates, a roadmap shortcut, two sort orders, and a course filter",async()=>{
 const courses=[{courseId:"japanese",title:"Japanese",lessons:5,completed:1,nextLesson:2,completedLessons:[1],paymentStatus:"captured",
  bookmarks:[{lessonNumber:4,savedAt:"2026-12-02T10:00:00.000Z"},{lessonNumber:1,savedAt:"2026-12-01T10:00:00.000Z"}]},
  {courseId:"soft_skills",title:"Soft Skills",lessons:4,completed:0,nextLesson:1,completedLessons:[],paymentStatus:"captured",bookmarks:[]}];
 const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Student"}}):url==="/api/me/dashboard"?json({enrollments:courses}):json({status:"ok"}));
 await new Promise(setImmediate);
 const content=f.element("#dashboard-content");
 assert.equal(f.element("#dashboard-bookmarks").textContent,"2 saved lessons across 1 course.");
 assert.match(content.innerHTML,/data-open-bookmarks="japanese">Review saved lessons \(2\)/);
 assert.match(content.innerHTML,/datetime="2026-12-02T10:00:00.000Z"/);
 assert.match(content.innerHTML,/data-item="4"[^>]+aria-pressed="true"/);
 assert.match(content.innerHTML,/data-item="2"[^>]+aria-pressed="false"/);
 const roadmap={dataset:{roadmap:"japanese"}};
 const filter={dataset:{roadmapView:"japanese"},focus(){this.focused=true;},addEventListener(){}};
 const shortcut={dataset:{openBookmarks:"japanese"},addEventListener(_,fn){this.click=fn;}};
 const sort={dataset:{bookmarkOrder:"japanese"},value:"lesson",focus(){},addEventListener(_,fn){this.change=fn;}};
 content.querySelectorAll=sel=>({
   "[data-roadmap]":[roadmap],"[data-roadmap-view]":[filter],"[data-open-bookmarks]":[shortcut],"[data-bookmark-order]":[sort]
 }[sel]||[]);
 vm.runInContext("renderDashboard()",f.context);
 shortcut.click();
 assert.ok(roadmap.open&&filter.focused);
 assert.ok(content.innerHTML.indexOf('data-item="4"')<content.innerHTML.indexOf('data-item="1"'));
 assert.doesNotMatch(content.innerHTML,/data-bookmark="japanese" data-item="2"/);
 sort.change();
 assert.ok(content.innerHTML.indexOf('data-item="1"')<content.innerHTML.indexOf('data-item="4"'));
 f.element("#dashboard-saved-only").checked=true;
 f.events.get("#dashboard-saved-onlychange")();
 assert.doesNotMatch(content.innerHTML,/Soft Skills/);
 assert.match(content.innerHTML,/Japanese/);
 await f.events.get("#sign-outclick")({currentTarget:f.element("#sign-out")});
 assert.equal(f.element("#dashboard-bookmarks").textContent,"");
 assert.equal(f.element("#dashboard-saved-only").checked,false);
});

test("bookmark failure is retryable and an older refresh cannot erase a confirmed save",async()=>{
 const lesson={courseId:"japanese",title:"Japanese",lessons:5,completed:0,nextLesson:1,completedLessons:[],paymentStatus:"captured",bookmarks:[]};
 let oldRead, delay=false, fail=true, writes=0;
 const f=fixture(async (url,options)=>{
  if(url==="/api/auth/me")return json({user:{name:"Student"}});
  if(url==="/api/me/dashboard")return delay?new Promise(resolve=>{oldRead=resolve;}):json({enrollments:[lesson]});
  if(url.endsWith("/bookmarks")){
   writes++;
   assert.deepEqual(JSON.parse(options.body),{lessonNumber:1,bookmarked:true});
   if(fail)throw Error("network");
   return json({lessonNumber:1,bookmarked:true,savedAt:"2026-12-01T10:00:00.000Z"});
  }
  return json({status:"ok"});
 });
 await new Promise(setImmediate);
 const box=f.element("#dashboard-content");
 const btn={disabled:false,dataset:{bookmark:"japanese",item:"1"},getAttribute:()=>"false",addEventListener(_,fn){this.click=fn;}};
 box.querySelectorAll=sel=>sel==="[data-bookmark]"?[btn]:[];
 vm.runInContext("renderDashboard()",f.context);
 await btn.click();
 assert.equal(btn.disabled,false);
 assert.match(f.element("#dashboard-status").textContent,/Check your connection/);
 assert.doesNotMatch(box.innerHTML,/Review saved lessons/);
 delay=true;fail=false;
 const pending=vm.runInContext("loadDashboard()",f.context);
 await btn.click();
 oldRead(json({enrollments:[{...lesson,completed:1,completedLessons:[1],nextLesson:2}]}));
 await pending;
 assert.equal(writes,2);
 assert.match(box.innerHTML,/1 of 5 lessons complete/);
 assert.match(box.innerHTML,/Review saved lessons \(1\)/);
});

test("paid learners open authored lesson content as text and sign-out clears the lesson",async()=>{
  let opened=0;
  const lesson={courseId:"service_desk",lessonNumber:1,title:"<not markup>",explanation:"A real explanation for the learner.",practice:"Write a short intake."};
  const f=fixture(async url=>url==="/api/auth/me"?json({user:{name:"Synthetic"}}):url==="/api/me/dashboard"?json({enrollments:[{courseId:"service_desk",title:"Service desk",lessons:12,completed:0,nextLesson:1,paymentStatus:"captured"}]}):url.includes("/lessons/")?json(lesson):json({status:"ok"}));
  const dialog=f.element("#lesson-dialog");
  dialog.showModal=()=>{opened++;dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  await new Promise(setImmediate);
  assert.match(f.element("#dashboard-content").innerHTML,/Study lesson 1/);
  await vm.runInContext('openLesson("service_desk",1)',f.context);
  assert.equal(opened,1);
  assert.equal(f.element("#lesson-title").textContent,"<not markup>");
  assert.equal(f.element("#lesson-practice").textContent,lesson.practice);
  await f.events.get("#sign-outclick")({currentTarget:f.element("#sign-out")});
  assert.equal(dialog.open,false);
  assert.equal(f.element("#lesson-title").textContent,"");
  assert.equal(f.element("#lesson-practice").textContent,"");
});
test("marketing no longer promises unsupported certificate or live sessions",()=>{
  assert.doesNotMatch(html,/BEST SELLER|Certificate included|6 hours of content|Live Q&amp;A/);
  assert.match(html,/written lessons, worked examples and independent practice/);
});
