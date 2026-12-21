const courseData={service_desk:{name:"IT Service Desk Mastery",price:"₹1,499"},japanese:{name:"Japanese for Beginners",price:"₹999"},soft_skills:{name:"Soft Skills for Professionals",price:"₹799"}};
const enrolDialog=document.querySelector("#enrol-dialog"),accountDialog=document.querySelector("#account-dialog"),enrolForm=document.querySelector("#enrol-form"),accountForm=document.querySelector("#account-form");let user=null,accountMode="login",pendingCourse=null;
const statusFor=form=>form.querySelector(".form-status"),showStatus=(form,text,error=false)=>{const el=statusFor(form);el.textContent=text;el.classList.toggle("error",error);},body=form=>Object.fromEntries(new FormData(form));
async function request(url,options={}){let response;try{response=await fetch(url,options);}catch{throw Error("Could not connect. Check your connection and try again.");}if(!response.headers.get("content-type")?.includes("application/json"))throw Error("Online accounts and enrolment are unavailable on this copy of the site.");let data;try{data=await response.json();}catch{throw Error("The site returned an unreadable response. Try again.");}if(!response.ok)throw Error(typeof data?.error==="string"?data.error:"Something went wrong");return data;}
function lockForm(form) { if(form.getAttribute("aria-busy")==="true")return false;form.setAttribute("aria-busy","true");form.querySelector("[type=submit]").disabled=true;return true; }
function unlockForm(form) { form.removeAttribute("aria-busy");form.querySelector("[type=submit]").disabled=false; }
function dashStatus(text){document.querySelector("#dashboard-status").textContent=text;}
function escapeHtml(text){return String(text).replace(/[&<>'"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;","\"":"&quot;"}[char]));}
function renderAccount(){const button=document.querySelector("#account-button");button.textContent=user?`Hi, ${user.name.split(" ")[0]}`:"Sign in";}
let dashboardCourses=[];
let refreshSequence=0;
let authSequence=0;
let handledCourseHash=null;
const savingCourses = new Set();
const foldSearch = value => value.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
function applyCourseLink(){
  if(!user)return;
  const hash=globalThis.location?.hash || "";
  if(hash===handledCourseHash)return;
  handledCourseHash=null;
  const id=/^#course-([a-z_]+)$/.exec(hash)?.[1];
  if(!id){handledCourseHash=null;return;}
  if(!Object.hasOwn(courseData,id)||!dashboardCourses.some(course=>course.courseId===id))return;
  handledCourseHash=hash;
  document.querySelector("#dashboard-search").value="";
  document.querySelector("#dashboard-filter").value="all";
  renderDashboard();
  const title=document.getElementById?.("course-"+id);
  if(title){title.focus();title.scrollIntoView?.({block:"nearest"});}
}
globalThis.addEventListener?.("hashchange",applyCourseLink);
async function loadDashboard() {
  if (!user) return;
  const viewer = user;
  const sequence=++refreshSequence;
  let data;
  try{data=await request("/api/me/dashboard");}catch(error){
    if(user!==viewer || sequence!==refreshSequence)return false;
    throw error;
  }
  if(user!==viewer || sequence!==refreshSequence)return false;
  if(!Array.isArray(data?.enrollments)||data.enrollments.some(row=>!row||typeof row.title!=="string"||
    typeof row.courseId!=="string"||!Number.isSafeInteger(row.lessons)||row.lessons<1||
    !Number.isSafeInteger(row.completed)||row.completed<0||row.completed>row.lessons)){
    throw Error("Course progress could not be read. Refresh to try again.");
  }
  dashboardCourses=data.enrollments;
  renderDashboard();
  applyCourseLink();
  return true;
}
function renderDashboard(){
  const view=document.querySelector('#dashboard-filter').value || 'all';
  const query=foldSearch((document.querySelector('#dashboard-search').value || '').trim());
  const matchesState=course=>view==="all"||
    (view==="completed"&&course.completed===course.lessons)||
    (view==="unstarted"&&course.completed===0)||
    (view==="active"&&course.completed>0&&course.completed<course.lessons);
  const results=dashboardCourses.filter(course=>foldSearch(course.title).includes(query)&&matchesState(course));
  const order=document.querySelector("#dashboard-order").value;
  if(order==="title")results.sort((a,b)=>a.title.localeCompare(b.title));
  if(order==="progress")results.sort((a,b)=>b.completed/b.lessons-a.completed/a.lessons||a.title.localeCompare(b.title));
  const courseCount=dashboardCourses.length;
  const finished=dashboardCourses.filter(course=>course.completed===course.lessons).length;
  const done=dashboardCourses.reduce((sum,course)=>sum+course.completed,0);
  const available=dashboardCourses.reduce((sum,course)=>sum+course.lessons,0);
  document.querySelector("#dashboard-overview").textContent=courseCount
    ? done+" of "+available+" lessons complete across "+courseCount+" "+(courseCount===1?"course":"courses")+"; "+finished+" finished."
    : "";
  const resume=dashboardCourses.filter(course=>course.paymentStatus==="captured"&&
    Object.hasOwn(courseData,course.courseId)&&Number.isInteger(course.nextLesson)&&
    Number.isFinite(Date.parse(course.lastCompletedAt)))
    .sort((a,b)=>Date.parse(b.lastCompletedAt)-Date.parse(a.lastCompletedAt))[0];
  document.querySelector("#dashboard-resume").innerHTML=resume
    ? '<a href="#course-'+resume.courseId+'">Resume '+escapeHtml(resume.title)+' · lesson '+resume.nextLesson+'</a>'
    : "";
  document.querySelector('#dashboard-count').textContent=dashboardCourses.length ? results.length+' of '+dashboardCourses.length+' courses shown' : '';
  const section = document.querySelector("#dashboard"), content = document.querySelector("#dashboard-content");
  section.hidden = false;
  const openRoadmaps=new Set([...content.querySelectorAll("details[data-roadmap][open]")].map(node=>node.dataset.roadmap));
  content.innerHTML = results.length ? `<div class="course-grid">${results.map(course => {
    const canProgress = Number.isInteger(course.nextLesson);
    const action = canProgress
      ? `<button class="link-button" data-course="${escapeHtml(course.courseId)}" data-lesson="${course.nextLesson}"${savingCourses.has(course.courseId)?" disabled":""}>Mark lesson ${course.nextLesson} complete →</button>`
      : course.completed === course.lessons ? '<p class="muted">Course complete</p>' : '';
    const roadmap = Array.isArray(course.completedLessons) && Number.isInteger(course.lessons) && course.lessons >= 1 && course.lessons <= 1000
      ? (() => {
        const completedLessons = new Set(course.completedLessons);
        const list = Array.from({length: course.lessons}, (_, index) => {
          const lesson = index+1;
          const status = completedLessons.has(lesson) ? "Completed" : lesson === course.nextLesson ? "Next up" : "Not yet completed";
          const undo=status==="Completed"?' <button type="button" class="link-button" data-course="'+escapeHtml(course.courseId)+'" data-lesson="'+lesson+'" data-undo="true" aria-label="Undo completion of lesson '+lesson+'"'+(savingCourses.has(course.courseId)?" disabled":"")+'>Undo completion</button>':'';
          return '<li'+(status==="Next up"?' aria-current="step"':'')+'>Lesson '+lesson+' · '+status+undo+'</li>';
        }).join("");
        return '<details data-roadmap="'+escapeHtml(course.courseId)+'"'+(openRoadmaps.has(course.courseId)?' open':'')+'><summary>Lesson roadmap</summary><ol role="list" style="list-style:none;padding-left:0">'+list+'</ol><p>Completion is a record of lessons marked done, not a mastery score.</p></details>';
      })() : "";
    const latest=Date.parse(course.lastCompletedAt);
    const last=Number.isFinite(latest)?'<p class="muted">Last completed activity: '+escapeHtml(new Date(latest).toLocaleDateString())+'</p>':'';
    const linked=Object.hasOwn(courseData,course.courseId);
    const anchor=linked?' id="course-'+course.courseId+'" tabindex="-1"':'';
    const directLink=linked?' <a href="#course-'+course.courseId+'" aria-label="Link to '+escapeHtml(course.title)+'">Link to this course</a>':'';
    return `<article class="course"><h3${anchor}>${escapeHtml(course.title)}</h3><p>${course.completed} of ${course.lessons} lessons complete</p><div class="progress" role="progressbar" aria-label="${escapeHtml(course.title)} progress" aria-valuemin="0" aria-valuemax="${course.lessons}" aria-valuenow="${course.completed}"><span style="width:${Math.round(course.completed / course.lessons * 100)}%"></span></div><p class="muted">Access: ${escapeHtml(course.paymentStatus)}</p>${action}${roadmap}${last}${directLink}</article>`;
  }).join("")}</div>` : dashboardCourses.length ? '<p class="muted">No courses match. Clear the filters to see all courses.</p>' : '<p class="muted">You have no enrolled courses yet. Choose a course above to begin.</p>';
  content.querySelectorAll("[data-lesson]").forEach(button => button.addEventListener("click", async () => {
    const viewer=user, course=button.dataset.course, lesson=button.dataset.lesson;
    if(!viewer||button.disabled||savingCourses.has(course))return;
    const undo=button.dataset.undo==="true";
    if(undo&&!globalThis.confirm?.("Mark this lesson as not completed?"))return;
    const wasFocused=document.activeElement===button;
    savingCourses.add(course);
    button.disabled = true;
    let saved=false;
    try {
      await request(`/api/courses/${encodeURIComponent(course)}/progress`, {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({lessonNumber:Number(lesson),...(undo?{completed:false}:{})})
      });
      saved=true;
      if(user!==viewer)return;
      const focusWasOnSave=wasFocused&&(document.activeElement===button||!document.activeElement||document.activeElement===document.body);
      if(await loadDashboard()){
        dashStatus(undo?`Lesson ${lesson} marked not completed.`:`Lesson ${lesson} marked complete.`);
        if(focusWasOnSave && (!document.activeElement||document.activeElement===document.body)){
          const next=[...content.querySelectorAll("[data-lesson]")].find(node=>node.dataset.course===course&&node.dataset.undo!=="true");
          const status=document.querySelector("#dashboard-status");
          if(next){next.disabled=false;next.focus({preventScroll:true});}
          else{status.setAttribute("tabindex","-1");status.focus({preventScroll:true});}
        }
      }
    } catch (error) {
      if(user===viewer)dashStatus(saved
        ? `Lesson ${lesson} ${undo?"updated":"saved"}. Refresh courses to see the latest progress.`
        : error.message);
    } finally {
      if(user===viewer){
        savingCourses.delete(course);
        button.disabled=false;
        for(const current of content.querySelectorAll("[data-lesson]")){
          if(current.dataset.course===course)current.disabled=false;
        }
      }
    }
  }));
}
accountDialog.addEventListener("close",()=>{if(!user)pendingCourse=null;});
document.querySelector('#dashboard-search').addEventListener('input',renderDashboard);
document.querySelector('#dashboard-filter').addEventListener('change',renderDashboard);
document.querySelector('#dashboard-order').addEventListener('change',renderDashboard);
document.querySelector('#dashboard-clear').addEventListener('click',()=>{
 document.querySelector('#dashboard-search').value='';
 document.querySelector('#dashboard-filter').value='all';
 document.querySelector('#dashboard-order').value='recent';
 renderDashboard();
 document.querySelector('#dashboard-search').focus();
});
document.querySelector('#dashboard-refresh').addEventListener('click',async event=>{
 const button=event.currentTarget;
 if(button.disabled)return;
 button.disabled=true;
 const viewer=user;
 try{if(await loadDashboard())dashStatus('Courses refreshed.');}catch(error){if(user===viewer)dashStatus(error.message);}finally{button.disabled=false;}
});
function openAccount(){showStatus(accountForm,"");accountDialog.showModal();}
function beginEnrollment(courseId){pendingCourse=courseId;if(!user){openAccount();showStatus(accountForm,"Create an account or sign in to enrol.");return;}if(enrolForm.getAttribute("aria-busy")==="true"){if(!enrolDialog.open)enrolDialog.showModal();return;}const course=courseData[courseId];enrolForm.courseId.value=courseId;enrolForm.name.value=user.name;enrolForm.email.value=user.email;document.querySelector("#course-name").textContent=course.name;document.querySelector("#course-price").textContent=`${course.price} · one-time payment`;showStatus(enrolForm,"");enrolDialog.showModal();}
document.querySelector("#year").textContent=new Date().getFullYear();document.querySelectorAll("[data-open-contact]").forEach(button=>button.addEventListener("click",()=>document.querySelector("#contact").scrollIntoView({behavior:globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"})));document.querySelectorAll("[data-enrol]").forEach(button=>button.addEventListener("click",()=>beginEnrollment(button.dataset.enrol)));document.querySelector("#account-button").addEventListener("click",()=>user?document.querySelector("#dashboard").scrollIntoView({behavior:globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"}):openAccount());
document.querySelectorAll("dialog .close").forEach(button=>button.addEventListener("click",()=>button.closest("dialog").close()));
document.querySelector("#contact-form").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;if(!lockForm(form))return;showStatus(form,"Sending…");try{const result=await request("/api/leads",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body(form))});form.reset();showStatus(form,result.message);}catch(error){showStatus(form,error.message,true);}finally{unlockForm(form);}});
document.querySelector("#account-toggle").addEventListener("click",()=>{accountMode=accountMode==="login"?"register":"login";const signup=accountMode==="register";document.querySelector("#account-title").textContent=signup?"Create your account":"Sign in";document.querySelector("#signup-name").hidden=!signup;accountForm.elements.namedItem("name").required=signup;accountForm.elements.namedItem("password").autocomplete=signup?"new-password":"current-password";accountForm.elements.namedItem("password").minLength=signup?10:0;accountForm.querySelector("[type=submit]").textContent=signup?"Create account":"Sign in";document.querySelector("#account-toggle").textContent=signup?"Already have an account? Sign in":"Create an account";showStatus(accountForm,"");});
accountForm.addEventListener("submit",async event=>{event.preventDefault();if(!lockForm(accountForm))return;showStatus(accountForm,accountMode==="login"?"Signing in…":"Creating your account…");try{const result=await request(`/api/auth/${accountMode === "login" ? "login" : "register"}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body(accountForm))});authSequence++;user=result.user;renderAccount();accountDialog.close();void loadDashboard().catch(error=>{document.querySelector("#dashboard").hidden=false;dashStatus(error.message);});if(pendingCourse){const course=pendingCourse;pendingCourse=null;beginEnrollment(course);}}catch(error){showStatus(accountForm,error.message,true);}finally{unlockForm(accountForm);}});
enrolForm.addEventListener("submit",async event=>{event.preventDefault();if(typeof Razorpay!=="function"){showStatus(enrolForm,"Secure checkout did not load. Reload before trying again.",true);return;}if(!lockForm(enrolForm))return;showStatus(enrolForm,"Creating secure payment…");try{const order=await request("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({courseId:enrolForm.courseId.value})});let verifying=false;const checkout=new Razorpay({key:order.keyId,amount:order.amount,currency:order.currency,name:"Rajiv Teaches",description:order.course,order_id:order.orderId,prefill:order.prefill,theme:{color:"#155349"},modal:{ondismiss:()=>{if(!verifying)unlockForm(enrolForm);}},handler:async payment=>{verifying=true;try{const result=await request("/api/payments/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payment)});showStatus(enrolForm,result.message);}catch{showStatus(enrolForm,"Could not confirm payment. If money was deducted, contact us before paying again.",true);}}});checkout.on("payment.failed",()=>showStatus(enrolForm,"The payment did not complete. You have not been enrolled.",true));checkout.open();}catch(error){showStatus(enrolForm,error.message,true);unlockForm(enrolForm);}});
document.querySelector("#sign-out").addEventListener("click",async event=>{const button=event.currentTarget;if(button.disabled)return;button.disabled=true;try{await request("/api/auth/logout",{method:"POST"});authSequence++;user=null;pendingCourse=null;dashboardCourses=[];savingCourses.clear();handledCourseHash=null;if(globalThis.location?.hash.startsWith("#course-"))globalThis.history?.replaceState(null,"",location.pathname+location.search);refreshSequence++;document.querySelector("#dashboard-search").value="";document.querySelector("#dashboard-filter").value="all";document.querySelector("#dashboard-order").value="recent";document.querySelector("#dashboard-overview").textContent="";document.querySelector("#dashboard-resume").innerHTML="";document.querySelector("#dashboard-count").textContent="";unlockForm(enrolForm);showStatus(enrolForm,"");renderAccount();document.querySelector("#dashboard-content").replaceChildren();document.querySelector("#dashboard").hidden=true;dashStatus("");document.querySelector("#account-button").focus();}catch(error){dashStatus(error.message);}finally{button.disabled=false;}});
(async()=>{const attempt=authSequence;try{const data=await request("/api/auth/me");if(attempt!==authSequence)return;user=data.user;renderAccount();if(user)await loadDashboard();}catch{if(user&&attempt===authSequence){document.querySelector("#dashboard").hidden=false;dashStatus("Courses couldn’t load. Use Refresh to try again.");}}})();
