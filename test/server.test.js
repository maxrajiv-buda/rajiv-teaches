const test = require("node:test");
const assert = require("node:assert/strict");
const { server } = require("../server");

test("course catalogue and homepage are available", async (t) => {
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const address = server.address();
  const root = `http://127.0.0.1:${address.port}`;
  const [home, courses] = await Promise.all([fetch(`${root}/`), fetch(`${root}/api/courses`)]);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Learn skills that move your career forward/);
  assert.equal(courses.status, 200);
  assert.equal((await courses.json()).service_desk.amount, 149900);
});
