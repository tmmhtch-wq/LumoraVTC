const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const root = path.resolve(__dirname, "..");
const sourcePath = path.resolve(process.env.DATA_DIR || path.join(root, "data"), "lumora.sqlite");
const uploadsDir = path.resolve(process.env.UPLOADS_DIR || path.join(root, "public", "uploads"));
const importId = "lumora-local-sqlite-v1";
const rowTables = [
  ["gallery", ["id", "image", "description", "category", "featured", "created_at", "title", "sort_order"]],
  ["events", ["id", "name", "banner", "date", "departure", "destination", "server", "distance", "description", "truckersmp_url", "rsvp_url", "created_at"]],
  ["partners", ["id", "name", "logo", "description", "discord_url", "website_url", "enabled", "sort_order"]],
  ["dashboard_activity", ["id", "discord_id", "username", "action", "entity", "entity_id", "title", "created_at"]],
  ["reviews", ["id", "username", "avatar", "rating", "review", "status", "ip_hash", "created_at"]],
  ["staff_logins", ["discord_id", "username", "role", "last_seen"]],
];
const identityTables = ["gallery", "events", "partners", "dashboard_activity", "reviews"];
const contentTypes = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

async function main() {
  if (!fs.existsSync(sourcePath)) throw new Error("The local SQLite database was not found.");
  const connectionString = process.env.NETLIFY_DATABASE_URL;
  if (!connectionString) throw new Error("Set NETLIFY_DATABASE_URL from the linked Netlify database before importing.");

  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const sourceSettings = source.prepare("SELECT key, value FROM settings").all();
  const sourceRows = new Map(rowTables.map(([table]) => [table, source.prepare(`SELECT * FROM ${table}`).all()]));
  const uploadFiles = fs.existsSync(uploadsDir)
    ? fs.readdirSync(uploadsDir, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name)
    : [];
  source.close();

  const { getDatabase } = await import("@netlify/database");
  const database = getDatabase({ connectionString });
  const client = await database.pool.connect();
  let uploadedCount = 0;
  try {
    const existingImport = await client.query("SELECT id FROM data_imports WHERE id=$1", [importId]);
    if (existingImport.rowCount) throw new Error("The local SQLite import has already completed.");

    if (uploadFiles.length) {
      const siteID = process.env.NETLIFY_SITE_ID;
      const token = process.env.NETLIFY_AUTH_TOKEN;
      if (!siteID || !token) throw new Error("Set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN to import existing uploads.");
      const { getStore } = await import("@netlify/blobs");
      const store = getStore("lumora-uploads", { siteID, token });
      for (const filename of uploadFiles) {
        const extension = path.extname(filename).toLowerCase();
        const contentType = contentTypes[extension];
        if (!contentType || path.basename(filename) !== filename) {
          throw new Error(`Unsupported or unsafe upload filename: ${filename}`);
        }
        const filePath = path.join(uploadsDir, filename);
        const result = await store.set(filename, fs.readFileSync(filePath), { metadata: { contentType }, onlyIfNew: true });
        if (result.modified) uploadedCount += 1;
      }
    }

    await client.query("BEGIN");
    for (const row of sourceSettings) {
      await client.query(
        "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
        [row.key, row.value],
      );
    }
    for (const [table, columns] of rowTables) {
      const quotedColumns = columns.map(column => `"${column}"`).join(", ");
      const placeholders = columns.map((_column, index) => `$${index + 1}`).join(", ");
      const conflict = table === "staff_logins" ? "ON CONFLICT (discord_id) DO NOTHING" : "ON CONFLICT (id) DO NOTHING";
      for (const row of sourceRows.get(table)) {
        await client.query(
          `INSERT INTO "${table}" (${quotedColumns}) VALUES (${placeholders}) ${conflict}`,
          columns.map(column => row[column]),
        );
      }
    }
    for (const table of identityTables) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), EXISTS(SELECT 1 FROM "${table}"))`,
      );
    }
    await client.query("INSERT INTO data_imports (id) VALUES ($1)", [importId]);
    await client.query("COMMIT");

    const imported = Object.fromEntries([...sourceRows].map(([table, rows]) => [table, rows.length]));
    console.log(JSON.stringify({ settings: sourceSettings.length, records: imported, uploads: uploadedCount, sessionsRequireFreshLogin: true }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await database.pool.end();
  }
}

main().catch(error => {
  console.error(`SQLite import failed: ${error.message}`);
  process.exitCode = 1;
});
