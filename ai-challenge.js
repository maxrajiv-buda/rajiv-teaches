"use strict";
// No network, account, tracking, personal details, or exercise text is collected.
const CHALLENGE_STORAGE_KEY="rajiv-teaches:ai-challenge:v1";
function parseChallengeProgress(raw){
  try{
    const data=JSON.parse(raw||"[]");
    return Array.isArray(data)?[...new Set(data.filter(value=>Number.isInteger(value)&&value>=1&&value<=7))].sort((a,b)=>a-b):[];
  }catch{return [];}
}
function challengeProgress(storage){
  let completed=[],persistent=Boolean(storage),resetFailed=false;
  try{if(storage)completed=parseChallengeProgress(storage.getItem(CHALLENGE_STORAGE_KEY));}
  catch{persistent=false;}
  function save(){
    if(persistent)try{storage.setItem(CHALLENGE_STORAGE_KEY,JSON.stringify(completed));}
    catch{persistent=false;}
  }
  return {
    state(){return {completed:[...completed],persistent,resetFailed,next:[1,2,3,4,5,6,7].find(day=>!completed.includes(day))??null};},
    mark(day,checked){
      if(!Number.isInteger(day)||day<1||day>7||typeof checked!=="boolean")return this.state();
      const next=new Set(completed);
      if(checked)next.add(day);else next.delete(day);
      completed=[...next].sort((a,b)=>a-b);save();return this.state();
    },
    reset(){
      completed=[];resetFailed=false;
      try{
        if(storage)storage.removeItem(CHALLENGE_STORAGE_KEY);
      }catch{persistent=false;resetFailed=true;}
      return this.state();
    }
  };
}
function mountChallenge(document,storage){
  const state=challengeProgress(storage);
  const panel=document.querySelector("#challenge-progress-panel");
  const bar=document.querySelector("#challenge-progress"), status=document.querySelector("#challenge-status");
  const resume=document.querySelector("#challenge-resume"), note=document.querySelector("#challenge-storage");
  const reset=document.querySelector("#challenge-reset"),checks=[...document.querySelectorAll("[data-day]")];
  function paint(){
    const current=state.state(), count=current.completed.length;
    checks.forEach(input=>{input.checked=current.completed.includes(Number(input.dataset.day));});
    bar.value=count;bar.textContent=count+" of 7";
    status.textContent=count===7?"All 7 practices marked complete. Revisit any day when you need to.":count+" of 7 practices marked complete.";
    note.textContent=current.resetFailed?"Saved checkmarks could not be cleared. To remove them permanently, clear this site’s data in your browser.":current.persistent?"Progress checkmarks stay in this browser; nothing is submitted to Rajiv Teaches.":"Local storage is unavailable. Checkmarks work for this page visit only.";
    resume.textContent=current.next===null?"Review the seven days":(count===0?"Start day ":"Continue with day ")+current.next;
    resume.href=current.next===null?"#challenge-lessons":"#day-"+current.next;
    reset.disabled=count===0;
  }
  checks.forEach(input=>input.addEventListener("change",()=>{state.mark(Number(input.dataset.day),input.checked);paint();}));
  resume.addEventListener("click",()=>{
    const next=state.state().next;
    if(next!==null){const target=document.querySelector("#day-"+next+" details");if(target)target.open=true;}
  });
  reset.addEventListener("click",()=>{state.reset();paint();resume.focus();});
  document.querySelectorAll("[data-progress-controls]").forEach(node=>{node.hidden=false;});
  panel.hidden=false;paint();
}

// Knowledge answers stay in DOM memory only; lesson progress is independent.
function mountKnowledgeCheck(document){
  const score=document.querySelector("#challenge-knowledge-score");
  if(!score)return;
  const questions=[...document.querySelectorAll("[data-knowledge-question]")];
  function paint(){
    let answered=0,correct=0;
    questions.forEach(question=>{
      const selected=question.querySelector("input:checked"),feedback=question.querySelector("[data-knowledge-feedback]");
      feedback.hidden=!selected;
      if(selected){
        answered++;
        const right=selected.dataset.correct==="true";
        if(right)correct++;
        feedback.textContent=right?"Good choice. Open the explanation to reflect.":"Try again, or open the explanation and revisit the lesson.";
      }else{feedback.textContent="";}
    });
    score.textContent=answered+" of "+questions.length+" answered · "+correct+" correct so far. Practice only; not a certificate.";
  }
  questions.forEach(question=>question.addEventListener("change",paint));
  score.hidden=false;
  paint();
}
if(typeof module!=="undefined"&&module.exports)module.exports={parseChallengeProgress,challengeProgress,mountChallenge,mountKnowledgeCheck,CHALLENGE_STORAGE_KEY};
if(typeof document!=="undefined"){
  let storage;
  try{storage=window.localStorage;}catch{}
  mountChallenge(document,storage);
  mountKnowledgeCheck(document);
}
