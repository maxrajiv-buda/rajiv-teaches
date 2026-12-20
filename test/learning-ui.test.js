const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.join(__dirname,"..");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const js=fs.readFileSync(path.join(root,"app.js"),"utf8");
function fixture(fetch){
 const events=new Map(), elements=new Map();
 const element=(key)=>{
  if(elements.has(key))return elements.get(key);
  const attrs=new Map();
  const n={classList:{toggle(){}},addEventListener(type,fn){events.set(key+type,fn);},querySelector(selector){return element(key+selector);}, querySelectorAll(){return [];}, getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),replaceChildren(){this.cleared=true;},focus(){this.focused=true;},reset(){}, elements:{namedItem:name=>element(key+name)}};
  elements.set(key,n);return n;
 };
 const context=vm.createContext({fetch,document:{querySelector:element,querySelectorAll:()=>[]},FormData:class { *[Symbol.iterator](){} }});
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
