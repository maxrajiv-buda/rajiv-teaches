#!/usr/bin/env node
"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { DatabaseSync, backup } = require("node:sqlite");

const requiredTables = ["users", "sessions", "leads", "orders", "payments",
  "enrollments", "lesson_progress", "lesson_bookmarks", "webhook_events"];

async function regularFile(filename) {
  if (!(await fs.lstat(filename)).isFile()) throw new Error("Expected a regular SQLite file");
}

async function verify(filename) {
  await regularFile(filename);
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const integrity = db.prepare("PRAGMA quick_check").all();
    if (integrity.length !== 1 || integrity[0].quick_check !== "ok") {
      throw new Error("SQLite integrity check failed");
    }
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name));
    if (!requiredTables.every(table => tables.has(table))) throw new Error("Rajiv Teaches schema incomplete");
    if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("SQLite relationship check failed");
  } finally { db.close(); }
}

async function snapshot(source, destination) {
  await regularFile(source);
  const open = new DatabaseSync(source, { readOnly: true });
  let stage;
  try {
    stage = await fs.mkdtemp(path.join(path.dirname(destination), ".rajiv-backup-"));
    const temporary = path.join(stage, "snapshot.sqlite");
    await backup(open, temporary);
    await fs.chmod(temporary, 0o600);
    await verify(temporary);
    const file = await fs.open(temporary, "r");
    try { await file.sync(); } finally { await file.close(); }
    // Atomic no-overwrite publication on the same filesystem.
    await fs.link(temporary, destination);
  } finally {
    open.close();
    if (stage) await fs.rm(stage, { recursive: true, force: true });
  }
}

async function main(args) {
  const [mode, file, ...extra] = args;
  if (!file || extra.length || !["snapshot", "verify"].includes(mode)) {
    console.error("Usage: node scripts/database-backup.cjs snapshot|verify /path/to/backup.sqlite");
    return 2;
  }
  const target = path.resolve(file);
  const db = path.join(process.env.RAJIV_TEACHES_DATA_DIR || path.resolve(__dirname, "../data"), "rajiv-teaches.sqlite");
  try {
    await (mode === "snapshot" ? snapshot(db, target) : verify(target));
  } catch (error) {
    if (error.code === "EEXIST") console.error("Destination already exists. Use a new backup filename.");
    else console.error("Database check failed. Check paths, permissions and snapshot integrity.");
    return 1;
  }
  console.log(mode === "snapshot" ? "New verified SQLite snapshot saved." : "SQLite integrity and schema checks passed.");
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; });
module.exports = { snapshot, verify };
