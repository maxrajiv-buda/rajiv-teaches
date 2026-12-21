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
 assert.match(rendered,/<li aria-current="step">Lesson 2 · Next up/);
 assert.match(rendered,/Lesson 3 · Completed/);
 assert.match(rendered,/Lesson 4 · Not yet completed/);
 assert.match(rendered,/not a mastery score/);
});
