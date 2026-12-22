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
let lessonSequence=0;
function clearLessonDialog(){
  lessonSequence++;
  const dialog=document.querySelector('#lesson-dialog');
  if(dialog?.open)dialog.close();
  for(const id of ['#lesson-title','#lesson-explanation','#lesson-practice']){const el=document.querySelector(id);if(el)el.textContent='';}
}
async function openLesson(course,lesson){
  const viewer=user,sequence=++lessonSequence;
  if(!viewer||!Object.hasOwn(courseData,course)||!Number.isSafeInteger(lesson)||lesson<1)return;
  try{
    const data=await request(`/api/courses/${encodeURIComponent(course)}/lessons/${lesson}`);
    if(user!==viewer||sequence!==lessonSequence)return;
    if(data?.courseId!==course||data.lessonNumber!==lesson||['title','explanation','practice'].some(key=>typeof data[key]!=='string'||!data[key].trim()))throw Error('Lesson could not be loaded.');
    const dialog=document.querySelector('#lesson-dialog');
    document.querySelector('#lesson-title').textContent=data.title;
    document.querySelector('#lesson-explanation').textContent=data.explanation;
    document.querySelector('#lesson-practice').textContent=data.practice;
    if(!dialog.open){dialog.addEventListener('close',()=>{for(const id of ['#lesson-title','#lesson-explanation','#lesson-practice'])document.querySelector(id).textContent='';},{once:true});dialog.showModal();}
  }catch(error){if(user===viewer&&sequence===lessonSequence)dashStatus(error.message);}
}
let refreshSequence=0;
let authSequence=0;
let handledCourseHash=null;
let coursePage=1;
const roadmapViews=new Map();
const bookmarkOrders=new Map();
const savingBookmarks=new Set();
let bookmarkRevision=0;
const bookmarkRevisions=new Map();
function courseBookmarks(course){
  const byLesson=new Map();
  if(course.paymentStatus!=="captured"||!Array.isArray(course.bookmarks))return byLesson;
  for(const {lessonNumber,savedAt} of course.bookmarks.filter(entry=>entry&&typeof entry==="object")){
    const time=Date.parse(savedAt);
    if(Number.isInteger(lessonNumber)&&lessonNumber>=1&&lessonNumber<=course.lessons&&Number.isFinite(time)){
      byLesson.set(lessonNumber,{lessonNumber,savedAt:new Date(time).toISOString()});
    }
  }
  return byLesson;
}
const savedStatuses=new Set(["all","unstarted","active","completed"]);
const savedOrders=new Set(["recent","title","progress"]);
function dashboardPreferences(read=false, clear=false){
  const current=globalThis.location;
  if(!current||typeof URLSearchParams!=="function")return;
  const query=new URLSearchParams(current.search);
  const status=document.querySelector("#dashboard-filter"), order=document.querySelector("#dashboard-order");
  if(read){
    const view=query.get("course_status"), sort=query.get("course_order");
    if(savedStatuses.has(view))status.value=view;
    if(savedOrders.has(sort))order.value=sort;
    return;
  }
  const before=query.toString();
  const set=(key,value,defaultValue)=>{if(clear||value===defaultValue)query.delete(key);else query.set(key,value);};
  set("course_status",savedStatuses.has(status.value)?status.value:"all","all");
  set("course_order",savedOrders.has(order.value)?order.value:"recent","recent");
  const after=query.toString();
  if(before!==after)globalThis.history?.replaceState(null,"",current.pathname+(after?"?"+after:"")+current.hash);
}
dashboardPreferences(true);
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
  document.querySelector("#dashboard-saved-only").checked=false;
  const order=document.querySelector("#dashboard-order").value;
  const courses=[...dashboardCourses];
  if(order==="title")courses.sort((a,b)=>a.title.localeCompare(b.title));
  if(order==="progress")courses.sort((a,b)=>b.completed/b.lessons-a.completed/a.lessons||a.title.localeCompare(b.title));
  coursePage=Math.floor(courses.findIndex(item=>item.courseId===id)/6)+1;
  renderDashboard();
  const title=document.getElementById?.("course-"+id);
  if(title){title.focus();title.scrollIntoView?.({block:"nearest"});}
}
globalThis.addEventListener?.("hashchange",applyCourseLink);
async function loadDashboard() {
  if (!user) return;
  const viewer = user;
  const sequence=++refreshSequence, bookmarkReadRevision=bookmarkRevision;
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
  const previous=new Map(dashboardCourses.map(course=>[course.courseId,course.bookmarks]));
  dashboardCourses=data.enrollments.map(course=>{
    if(course.paymentStatus==="captured"&&(bookmarkRevisions.get(course.courseId)||0)>bookmarkReadRevision&&previous.has(course.courseId)){
      return {...course,bookmarks:previous.get(course.courseId)};
    }
    return course;
  });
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
  const onlySaved=document.querySelector("#dashboard-saved-only").checked;
  const results=dashboardCourses.filter(course=>foldSearch(course.title).includes(query)&&matchesState(course)&&(!onlySaved||courseBookmarks(course).size>0));
  const order=document.querySelector("#dashboard-order").value;
  if(order==="title")results.sort((a,b)=>a.title.localeCompare(b.title));
  if(order==="progress")results.sort((a,b)=>b.completed/b.lessons-a.completed/a.lessons||a.title.localeCompare(b.title));
  const pages=Math.max(1,Math.ceil(results.length/6));
  coursePage=Math.min(pages,Math.max(1,coursePage));
  const pageStart=(coursePage-1)*6;
  const shown=results.slice(pageStart,pageStart+6);
  const pager=document.querySelector("#dashboard-pager");
  pager.hidden=pages===1;
  document.querySelector("#dashboard-page-label").textContent=pages===1?"":"Page "+coursePage+" of "+pages;
  document.querySelector("#dashboard-prev").disabled=coursePage===1;
  document.querySelector("#dashboard-next").disabled=coursePage===pages;
  const courseCount=dashboardCourses.length;
  const reviewCounts=dashboardCourses.map(course=>courseBookmarks(course).size).filter(Boolean);
  document.querySelector("#dashboard-bookmarks").textContent=reviewCounts.length
    ? `${reviewCounts.reduce((sum,count)=>sum+count,0)} saved lessons across ${reviewCounts.length} ${reviewCounts.length===1?"course":"courses"}.`
    : "";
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
  content.innerHTML = shown.length ? `<div class="course-grid">${shown.map(course => {
    const canProgress = Number.isInteger(course.nextLesson);
    const action = canProgress
      ? `<button class="link-button" data-course="${escapeHtml(course.courseId)}" data-lesson="${course.nextLesson}"${savingCourses.has(course.courseId)?" disabled":""}>Mark lesson ${course.nextLesson} complete →</button>`
      : course.completed === course.lessons ? '<p class="muted">Course complete</p>' : '';
    const roadmap = Array.isArray(course.completedLessons) && Number.isInteger(course.lessons) && course.lessons >= 1 && course.lessons <= 1000
      ? (() => {
        const completedLessons = new Set(course.completedLessons);
        const view=roadmapViews.get(course.courseId)||"all";
        const bookmarks=courseBookmarks(course);
        const order=bookmarkOrders.get(course.courseId)||"recent";
        const lessons=view==="bookmarked"
          ? [...bookmarks.keys()].sort((a,b)=>order==="lesson"?a-b:bookmarks.get(b).savedAt.localeCompare(bookmarks.get(a).savedAt)||a-b)
          : Array.from({length:course.lessons},(_,i)=>i+1);
        const completionFilter=view==="finished"||view==="remaining";
        const visibleLessons=lessons.filter(lesson=>!completionFilter||(view==="finished")===completedLessons.has(lesson));
        const list = visibleLessons.map(lesson => {
          const completed=completedLessons.has(lesson);

          const status = completed ? "Completed" : lesson === course.nextLesson ? "Next up" : "Not yet completed";
          const undo=status==="Completed"?' <button type="button" class="link-button" data-course="'+escapeHtml(course.courseId)+'" data-lesson="'+lesson+'" data-undo="true" aria-label="Undo completion of lesson '+lesson+'"'+(savingCourses.has(course.courseId)?" disabled":"")+'>Undo completion</button>':'';
          const bookmark=bookmarks.get(lesson);
          const time=bookmark?'<span class="muted"> · Saved <time datetime="'+bookmark.savedAt+'">'+escapeHtml(new Date(bookmark.savedAt).toLocaleDateString())+'</time></span>':"";
          const toggle=course.paymentStatus==="captured"
            ? ` <button type="button" class="link-button" data-bookmark="${escapeHtml(course.courseId)}" data-item="${lesson}" aria-label="Save for review: lesson ${lesson}" aria-pressed="${Boolean(bookmark)}"${savingBookmarks.has(course.courseId+":"+lesson)?" disabled":""}>Save for review</button>`
            : "";
          const study=course.paymentStatus==="captured"?` <button type="button" class="link-button" data-study="${escapeHtml(course.courseId)}" data-item="${lesson}">Open lesson ${lesson}</button>`:"";
          return '<li'+(status==="Next up"?' aria-current="step" data-next-point tabindex="-1"':'')+'>Lesson '+lesson+' · '+status+study+undo+toggle+time+'</li>';
        }).join("");
        return '<details data-roadmap="'+escapeHtml(course.courseId)+'"'+(openRoadmaps.has(course.courseId)?' open':'')+'><summary>Lesson roadmap</summary><label>Show <select data-roadmap-view="'+escapeHtml(course.courseId)+'"><option value="all"'+(view==="all"?" selected":"")+'>All lessons</option><option value="finished"'+(view==="finished"?" selected":"")+'>Completed</option><option value="remaining"'+(view==="remaining"?" selected":"")+'>Remaining</option>'+(course.paymentStatus==="captured"?'<option value="bookmarked"'+(view==="bookmarked"?" selected":"")+'>Saved for review</option>':"")+'</select></label>'
          +(view==="bookmarked"?`<label>Saved lesson order <select data-bookmark-order="${escapeHtml(course.courseId)}"><option value="recent"${order==="recent"?" selected":""}>Recently saved</option><option value="lesson"${order==="lesson"?" selected":""}>Lesson order</option></select></label>`:"")
          +(canProgress?'<button type="button" class="link-button" data-jump="'+escapeHtml(course.courseId)+'">Find next lesson</button>':'')
          +'<p role="status">'+(visibleLessons.length?visibleLessons.length+' of '+course.lessons+' lessons shown':view==="bookmarked"?'No saved lessons yet. Switch to All lessons and save one for review.':'No lessons match this roadmap filter.')+'</p>'
          +'<ol role="list" style="list-style:none;padding-left:0">'+list+'</ol><p>Completion is a record of lessons marked done, not a mastery score.</p></details>';
      })() : "";
    const savedCount=courseBookmarks(course).size;
    const review=savedCount?`<button type="button" class="link-button" data-open-bookmarks="${escapeHtml(course.courseId)}">Review saved lessons (${savedCount})</button>`:"";
    const latest=Date.parse(course.lastCompletedAt);
    const last=Number.isFinite(latest)?'<p class="muted">Last completed activity: '+escapeHtml(new Date(latest).toLocaleDateString())+'</p>':'';
    const linked=Object.hasOwn(courseData,course.courseId);
    const anchor=linked?' id="course-'+course.courseId+'" tabindex="-1"':'';
    const directLink=linked?' <a href="#course-'+course.courseId+'" aria-label="Link to '+escapeHtml(course.title)+'">Link to this course</a>':'';
    return `<article class="course"><h3${anchor}>${escapeHtml(course.title)}</h3><p>${course.completed} of ${course.lessons} lessons complete</p><div class="progress" role="progressbar" aria-label="${escapeHtml(course.title)} progress" aria-valuemin="0" aria-valuemax="${course.lessons}" aria-valuenow="${course.completed}"><span style="width:${Math.round(course.completed / course.lessons * 100)}%"></span></div><p class="muted">Access: ${escapeHtml(course.paymentStatus)}</p>${canProgress&&course.paymentStatus==="captured"?`<button type="button" class="button button-small" data-study="${escapeHtml(course.courseId)}" data-item="${course.nextLesson}">Study lesson ${course.nextLesson}</button>`:""}${action}${review}${roadmap}${last}${directLink}</article>`;
  }).join("")}</div>` : dashboardCourses.length ? '<p class="muted">No courses match. Clear the filters to see all courses.</p>' : '<p class="muted">You have no enrolled courses yet. Choose a course above to begin.</p>';
  content.querySelectorAll("[data-study]").forEach(button=>button.addEventListener("click",()=>openLesson(button.dataset.study,Number(button.dataset.item))));
  content.querySelectorAll("[data-roadmap-view]").forEach(input=>input.addEventListener("change",()=>{
    if(["all","finished","remaining","bookmarked"].includes(input.value)){
      roadmapViews.set(input.dataset.roadmapView,input.value);
      renderDashboard();
      [...content.querySelectorAll("[data-roadmap-view]")].find(el=>el.dataset.roadmapView===input.dataset.roadmapView)?.focus();
    }
  }));
  const findCourseControl=(selector,dataset,course)=>[...content.querySelectorAll(selector)].find(el=>el.dataset[dataset]===course);
  content.querySelectorAll("[data-open-bookmarks]").forEach(button=>button.addEventListener("click",()=>{
    const course=button.dataset.openBookmarks;
    roadmapViews.set(course,"bookmarked");
    renderDashboard();
    const roadmap=findCourseControl("[data-roadmap]","roadmap",course);
    if(roadmap){
      roadmap.open=true;
      findCourseControl("[data-roadmap-view]","roadmapView",course)?.focus();
    }
  }));
  content.querySelectorAll("[data-bookmark-order]").forEach(select=>select.addEventListener("change",()=>{
    if(select.value!=="recent"&&select.value!=="lesson")return;
    const course=select.dataset.bookmarkOrder;
    bookmarkOrders.set(course,select.value);
    renderDashboard();
    findCourseControl("[data-bookmark-order]","bookmarkOrder",course)?.focus();
  }));
  content.querySelectorAll("[data-bookmark]").forEach(button=>button.addEventListener("click",async()=>{
    const viewer=user, course=button.dataset.bookmark, lesson=Number(button.dataset.item), key=course+":"+lesson;
    if(!viewer||button.disabled||savingBookmarks.has(key))return;
    const desired=button.getAttribute("aria-pressed")!=="true";
    const wasFocused=document.activeElement===button;
    savingBookmarks.add(key);
    button.disabled=true;
    try{
      const result=await request(`/api/courses/${encodeURIComponent(course)}/bookmarks`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({lessonNumber:lesson,bookmarked:desired})
      });
      if(user!==viewer)return;
      if(result.lessonNumber!==lesson||result.bookmarked!==desired||(desired&&!Number.isFinite(Date.parse(result.savedAt)))){
        throw Error("Could not confirm the bookmark. Refresh courses to check.");
      }
      const currentCourse=dashboardCourses.find(entry=>entry.courseId===course&&entry.paymentStatus==="captured");
      if(!currentCourse)return;
      const markers=courseBookmarks(currentCourse);
      if(desired)markers.set(lesson,result);
      else markers.delete(lesson);
      currentCourse.bookmarks=[...markers.values()];
      bookmarkRevisions.set(course,++bookmarkRevision);
      savingBookmarks.delete(key);
      const moveFocus=wasFocused&&(document.activeElement===button||document.activeElement===document.body);
      renderDashboard();
      dashStatus(desired?`Lesson ${lesson} saved for review.`:`Lesson ${lesson} removed from saved lessons.`);
      if(moveFocus){
        const exact=[...content.querySelectorAll("[data-bookmark]")].find(el=>el.dataset.bookmark===course&&Number(el.dataset.item)===lesson);
        (exact||findCourseControl("[data-roadmap-view]","roadmapView",course))?.focus({preventScroll:true});
      }
    }catch(error){
      if(user===viewer)dashStatus(error.message);
    }finally{
      if(user===viewer){
        savingBookmarks.delete(key);
        button.disabled=false;
        for(const current of content.querySelectorAll("[data-bookmark]")){
          if(current.dataset.bookmark===course&&Number(current.dataset.item)===lesson)current.disabled=false;
        }
      }
    }
  }));
  content.querySelectorAll("[data-jump]").forEach(button=>button.addEventListener("click",()=>{
    roadmapViews.set(button.dataset.jump,"remaining");
    renderDashboard();
    const roadmap=[...content.querySelectorAll("[data-roadmap]")].find(el=>el.dataset.roadmap===button.dataset.jump);
    if(roadmap){roadmap.open=true;roadmap.querySelector("[data-next-point]")?.focus();}
  }));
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
document.querySelector("#dashboard-saved-only").addEventListener("change",()=>{coursePage=1;renderDashboard();});
document.querySelector('#dashboard-search').addEventListener('input',()=>{coursePage=1;renderDashboard();});
document.querySelector('#dashboard-filter').addEventListener('change',()=>{coursePage=1;dashboardPreferences();renderDashboard();});
document.querySelector('#dashboard-order').addEventListener('change',()=>{coursePage=1;dashboardPreferences();renderDashboard();});
document.querySelector("#dashboard-prev").addEventListener("click",()=>{if(coursePage>1){coursePage--;renderDashboard();}});
document.querySelector("#dashboard-next").addEventListener("click",()=>{if(!document.querySelector("#dashboard-next").disabled){coursePage++;renderDashboard();}});
document.querySelector('#dashboard-clear').addEventListener('click',()=>{
 document.querySelector('#dashboard-search').value='';
 document.querySelector('#dashboard-filter').value='all';
 document.querySelector('#dashboard-order').value='recent';
 document.querySelector("#dashboard-saved-only").checked=false;
 coursePage=1;dashboardPreferences();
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
document.querySelector("#sign-out").addEventListener("click",async event=>{const button=event.currentTarget;if(button.disabled)return;button.disabled=true;try{await request("/api/auth/logout",{method:"POST"});authSequence++;user=null;clearLessonDialog();pendingCourse=null;dashboardCourses=[];savingCourses.clear();roadmapViews.clear();savingBookmarks.clear();bookmarkOrders.clear();bookmarkRevisions.clear();bookmarkRevision=0;document.querySelector("#dashboard-saved-only").checked=false;document.querySelector("#dashboard-bookmarks").textContent="";coursePage=1;dashboardPreferences(false,true);handledCourseHash=null;if(globalThis.location?.hash.startsWith("#course-"))globalThis.history?.replaceState(null,"",location.pathname+location.search);refreshSequence++;document.querySelector("#dashboard-search").value="";document.querySelector("#dashboard-filter").value="all";document.querySelector("#dashboard-order").value="recent";document.querySelector("#dashboard-overview").textContent="";document.querySelector("#dashboard-resume").innerHTML="";document.querySelector("#dashboard-count").textContent="";unlockForm(enrolForm);showStatus(enrolForm,"");renderAccount();document.querySelector("#dashboard-content").replaceChildren();document.querySelector("#dashboard").hidden=true;dashStatus("");document.querySelector("#account-button").focus();}catch(error){dashStatus(error.message);}finally{button.disabled=false;}});
(async()=>{const attempt=authSequence;try{const data=await request("/api/auth/me");if(attempt!==authSequence)return;user=data.user;renderAccount();if(user)await loadDashboard();}catch{if(user&&attempt===authSequence){document.querySelector("#dashboard").hidden=false;dashStatus("Courses couldn’t load. Use Refresh to try again.");}}})();
