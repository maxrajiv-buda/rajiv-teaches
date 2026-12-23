const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { snapshot, verify } = require("../scripts/database-backup.cjs");

test("verified snapshots include committed WAL changes and never replace destination", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "course-backup-"));
  t.after(async () => fs.rm(dir, { recursive: true, force: true }));
  const source = path.join(dir, "live.sqlite"), dest = path.join(dir, "backup.sqlite");
  const db = new DatabaseSync(source);
  try {
    db.exec("PRAGMA journal_mode=WAL");
    for (const table of ["users", "sessions", "leads", "orders", "payments", "enrollments",
      "lesson_progress", "lesson_bookmarks", "webhook_events"]) db.exec("CREATE TABLE " + table + "(id INTEGER PRIMARY KEY)");
    db.exec("INSERT INTO lesson_progress VALUES(17)");
    await snapshot(source, dest);
    await verify(dest);
    db.exec("INSERT INTO lesson_progress VALUES(18)");
    await assert.rejects(snapshot(source, dest), { code: "EEXIST" });
    const restored = new DatabaseSync(dest, { readOnly: true });
    try { assert.equal(restored.prepare("SELECT id FROM lesson_progress").get().id, 17); }
    finally { restored.close(); }
    if (process.platform !== "win32") assert.equal((await fs.stat(dest)).mode & 0o777, 0o600);
  } finally { db.close(); }
});

test("verification rejects an unrelated database and missing path without creating a file", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "course-backup-"));
  t.after(async () => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "bad.sqlite"), missing = path.join(dir, "missing.sqlite");
  new DatabaseSync(file).close();
  await assert.rejects(verify(file), /schema incomplete/);
  await assert.rejects(verify(missing), { code: "ENOENT" });
  await assert.rejects(fs.stat(missing), { code: "ENOENT" });
});
