const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { bindPostgres, createDatabase } = require("../database");

test("binds positional and named SQL parameters for PostgreSQL", () => {
  assert.deepEqual(bindPostgres("SELECT * FROM partners WHERE id=?", [7]), {
    text: "SELECT * FROM partners WHERE id=$1",
    values: [7],
  });
  assert.deepEqual(bindPostgres("UPDATE partners SET name=@name WHERE id=@id", { name: "Lumora", id: 7 }), {
    text: "UPDATE partners SET name=$1 WHERE id=$2",
    values: ["Lumora", 7],
  });
  assert.throws(() => bindPostgres("SELECT @missing", {}), /Missing SQL parameter: missing/);
});

test("local database supports inserts and rolls back failed transactions", async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumora-database-"));
  const db = createDatabase({ dataDir });
  t.after(async () => {
    await db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  await db.ready;

  const first = await db.run(
    "INSERT INTO partners (name, description) VALUES (?, ?) RETURNING id",
    ["Existing partner", "Visible on the site"],
  );
  assert.equal(first.lastInsertRowid, 1);
  await assert.rejects(db.transaction(async tx => {
    await tx.run("INSERT INTO partners (name, description) VALUES (?, ?)", ["Temporary partner", "Must roll back"]);
    throw new Error("force rollback");
  }), /force rollback/);
  assert.equal((await db.get("SELECT count(*) AS count FROM partners")).count, 1);
});

test("remote database mode reports a missing connection string without opening local SQLite", async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumora-remote-database-"));
  t.after(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const db = createDatabase({ dataDir, remote: true });

  await assert.rejects(db.ready, /Missing required environment variable NETLIFY_DATABASE_URL for Vercel/);
  assert.deepEqual(fs.readdirSync(dataDir), []);
});
