"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {parseChallengeProgress,challengeProgress,mountChallenge,mountKnowledgeCheck,CHALLENGE_STORAGE_KEY}=require("../ai-challenge.js");
const root=path.join(__dirname,"..");

function memoryStorage(){
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key),map};
}
test("seven open written days contain examples, exercises and checks, no external dependencies",()=>{
  const home=fs.readFileSync(path.join(root,"index.html"),"utf8");
  const html=fs.readFileSync(path.join(root,"ai-challenge.html"),"utf8");
  assert.match(home,/href="ai-challenge\.html"[^>]*>Start the free AI challenge/);
  for(let day=1;day<=7;day++){
    const section=html.match(new RegExp('<article class="challenge-day" id="day-'+day+'">([\\s\\S]*?)</article>'));
    assert.ok(section,"day "+day+" present");
    for(const heading of ["Learn","Worked example","Try it yourself","Check your work"])assert.ok(section[1].includes("<h3>"+heading+"</h3>"),"day "+day+" missing "+heading);
    assert.ok(section[1].includes('data-day="'+day+'"'));
  }
  assert.equal((html.match(/class="challenge-day" id="day-/g)||[]).length,7);
  assert.match(html,/No account, card or chatbot needed/);
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/<noscript>/);
  assert.doesNotMatch(html,/<form|<textarea|src="https?:|href="https?:|checkout\.razorpay|type="email"/i);
});
test("saved progress is bounded, resumes, reverses and clears across reloads",()=>{
  const storage=memoryStorage();
  assert.deepEqual(parseChallengeProgress('[7,2,2,0,8,"3",null]'),[2,7]);
  for(const input of ['{}','not json','null','[true,1.5]'])assert.deepEqual(parseChallengeProgress(input),[]);
  const c=challengeProgress(storage);
  assert.equal(c.state().next,1);
  c.mark(2,true);c.mark(1,true);c.mark(1,true);c.mark(9,true);c.mark(3,"yes");
  assert.deepEqual(JSON.parse(storage.getItem(CHALLENGE_STORAGE_KEY)),[1,2]);
  assert.equal(challengeProgress(storage).state().next,3);
  c.mark(1,false);assert.equal(challengeProgress(storage).state().next,1);
  for(let i=1;i<=7;i++)c.mark(i,true);
  assert.equal(challengeProgress(storage).state().next,null);
  assert.equal(c.reset().next,1);assert.equal(storage.map.size,0);
  assert.deepEqual(challengeProgress(storage).state().completed,[]);
});
test("no-storage or blocked storage still supports session-only practice and reports reset failure",()=>{
  const unavailable=challengeProgress(undefined);
  assert.equal(unavailable.mark(3,true).persistent,false);assert.deepEqual(unavailable.state().completed,[3]);
  const blocked=challengeProgress({getItem(){return "[]"},setItem(){throw Error("blocked")},removeItem(){throw Error("blocked")}});
  assert.equal(blocked.mark(1,true).persistent,false);
  assert.equal(blocked.reset().resetFailed,true);
  assert.deepEqual(blocked.state().completed,[]);
});
test("entry controls paint correct progress and next lesson without sending data",()=>{
  const nodes={};
  function node(){return {hidden:true,handlers:{},addEventListener(name,fn){this.handlers[name]=fn},focus(){this.focused=true}}}
  for(const id of ["challenge-progress-panel","challenge-progress","challenge-status","challenge-resume","challenge-storage","challenge-reset"])nodes["#"+id]=node();
  for(let i=1;i<=7;i++)nodes["#day-"+i+" details"]=node();
  const checks=Array.from({length:7},(_,i)=>({...node(),dataset:{day:String(i+1)}}));
  const controls=Array.from({length:7},node);
  const fakeDocument={querySelector:selector=>nodes[selector],querySelectorAll:selector=>selector==="[data-day]"?checks:controls};
  const storage=memoryStorage();mountChallenge(fakeDocument,storage);
  assert.equal(nodes["#challenge-progress-panel"].hidden,false);assert.ok(controls.every(el=>!el.hidden));
  checks[0].checked=true;checks[0].handlers.change();
  assert.equal(nodes["#challenge-progress"].value,1);assert.match(nodes["#challenge-resume"].href,/#day-2$/);
  nodes["#challenge-resume"].handlers.click();assert.equal(nodes["#day-2 details"].open,true);
  nodes["#challenge-reset"].handlers.click();assert.equal(nodes["#challenge-progress"].value,0);
  assert.equal(storage.map.size,0);assert.equal(nodes["#challenge-resume"].focused,true);
});
test("HTTP entry serves free challenge and script, blocks submitted data, preserves paid boundary",async t=>{
  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),"teaches-free-challenge-"));
  for(const name of ["server.js","index.html","styles.css","app.js","brand-mark.svg","ai-challenge.html","ai-challenge.js"])fs.copyFileSync(path.join(root,name),path.join(fixture,name));
  const key="RAJIV_TEACHES_DATA_DIR",old=process.env[key];process.env[key]=path.join(fixture,"db");
  let server;
  try{({server}=require(path.join(fixture,"server.js")));}finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(fixture,{recursive:true,force:true});});
  const origin="http://127.0.0.1:"+server.address().port;
  const home=await fetch(origin+"/");assert.match(await home.text(),/ai-challenge\.html/);
  const page=await fetch(origin+"/ai-challenge.html");assert.equal(page.status,200);
  assert.match(page.headers.get("content-security-policy"),/connect-src 'none'/);
  assert.match(page.headers.get("content-security-policy"),/form-action 'none'/);
  assert.doesNotMatch(page.headers.get("content-security-policy"),/razorpay/);
  assert.match(await page.text(),/Seven days to think better with AI/);
  const head=await fetch(origin+"/ai-challenge.html",{method:"HEAD"});assert.equal(head.status,200);assert.equal(await head.text(),"");
  const script=await fetch(origin+"/ai-challenge.js");assert.equal(script.status,200);assert.match(script.headers.get("content-type"),/javascript/);
  assert.doesNotMatch(await script.text(),/\bfetch\(|XMLHttpRequest|sendBeacon|https?:\/\//);
  const refused=await fetch(origin+"/ai-challenge.html",{method:"POST",body:"fixture-only"});
  assert.equal(refused.status,405);
  const paid=await fetch(origin+"/api/courses/service_desk/lessons/1");assert.equal(paid.status,401);
});

test("seven self-check scenarios independently reveal feedback without storing answers",()=>{
  const html=fs.readFileSync(path.join(root,"ai-challenge.html"),"utf8");
  assert.equal((html.match(/data-knowledge-question="/g)||[]).length,7);
  for(let day=1;day<=7;day++){
    const row=html.match(new RegExp('data-knowledge-question="'+day+'">([\\s\\S]*?)</fieldset>'))[1];
    assert.equal((row.match(/type="radio"/g)||[]).length,3);
    assert.equal((row.match(/data-correct="true"/g)||[]).length,1);
    assert.match(row,/Answer and explanation/);
    assert.ok(row.includes('href="#day-'+day+'"'));
  }
  const score={hidden:true};
  function q(){
    const feedback={hidden:true},question={selected:null,handlers:{},addEventListener(event,fn){this.handlers[event]=fn},
      querySelector(selector){return selector==="input:checked"?this.selected:feedback}};
    return {question,feedback};
  }
  const rows=Array.from({length:7},q);
  const doc={querySelector:()=>score,querySelectorAll:()=>rows.map(item=>item.question)};
  mountKnowledgeCheck(doc);
  assert.equal(score.hidden,false);
  assert.match(score.textContent,/0 of 7 answered/);
  rows[0].question.selected={dataset:{}};rows[0].question.handlers.change();
  assert.match(rows[0].feedback.textContent,/Try again/);
  assert.match(score.textContent,/1 of 7 answered · 0 correct/);
  rows[0].question.selected={dataset:{correct:"true"}};rows[0].question.handlers.change();
  assert.match(score.textContent,/1 of 7 answered · 1 correct/);
  rows[0].question.selected=null;rows[0].question.handlers.change();
  assert.equal(rows[0].feedback.hidden,true);
  assert.match(score.textContent,/0 of 7 answered/);
});
