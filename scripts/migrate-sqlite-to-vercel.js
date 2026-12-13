const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env.production.local") });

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

async function main() {
  if (!fs.existsSync(sourcePath)) throw new Error("The local SQLite database was not found.");
  const connectionString = process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
  if (!connectionString) throw new Error("Set POSTGRES_URL or DATABASE_URL to the destination PostgreSQL database.");
  if (!process.env.BLOB_READ_WRITE_TOKEN) console.warn("BLOB_READ_WRITE_TOKEN is not set; existing uploads will not be copied.");

  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const sourceSettings = source.prepare("SELECT key, value FROM settings").all();
  const sourceRows = new Map(rowTables.map(([table]) => [table, source.prepare(`SELECT * FROM ${table}`).all()]));
  source.close();

  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
      ? false
      : { rejectUnauthorized: false },
  });
  const client = await pool.connect();
  let uploadedCount = 0;
  try {
    const migrationSql = fs.readFileSync(path.join(root, "netlify", "database", "migrations", "0001_create_lumora_schema.sql"), "utf8");
    await client.query(migrationSql);
    const existingImport = await client.query("SELECT id FROM data_imports WHERE id=$1", [importId]);
    if (existingImport.rowCount) throw new Error("The local SQLite import has already completed.");

    if (process.env.BLOB_READ_WRITE_TOKEN && fs.existsSync(uploadsDir)) {
      const blob = await import("@vercel/blob");
      const files = fs.readdirSync(uploadsDir, { withFileTypes: true }).filter(entry => entry.isFile());
      for (const file of files) {
        if (![".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(path.extname(file.name).toLowerCase()) || path.basename(file.name) !== file.name) {
          throw new Error(`Unsupported or unsafe upload filename: ${file.name}`);
        }
        await blob.put(`lumora-uploads/${file.name}`, fs.readFileSync(path.join(uploadsDir, file.name)), {
          access: "public",
          addRandomSuffix: false,
          allowOverwrite: true,
        });
        uploadedCount += 1;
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

    const records = Object.fromEntries([...sourceRows].map(([table, rows]) => [table, rows.length]));
    console.log(JSON.stringify({ settings: sourceSettings.length, records, uploads: uploadedCount, sessionsRequireFreshLogin: true }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error(`SQLite to Vercel migration failed: ${error.message}`);
  process.exitCode = 1;
});
