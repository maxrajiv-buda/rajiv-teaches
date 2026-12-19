const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, copyFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

let fixture, server, root;
test.before(async () => {
  fixture = mkdtempSync(join(tmpdir(), "rajiv-teaches-test-"));
  for (const file of ["server.js", "index.html"]) copyFileSync(join(__dirname, "..", file), join(fixture, file));
  ({server} = require(join(fixture,"server.js")));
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
  const db = new DatabaseSync(join(fixture,"data","rajiv-teaches.sqlite"));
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
  assert.equal((await dashboard()).nextLesson,1);
  await complete(1);
  assert.equal((await dashboard()).nextLesson,3);
  for (let lesson=3; lesson<=8; lesson++) await complete(lesson);
  assert.equal((await dashboard()).completed,8);
  assert.equal((await dashboard()).nextLesson,null);
});
