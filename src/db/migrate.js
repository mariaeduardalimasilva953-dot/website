import { first, run } from "./db.js";

export async function migrate() {
  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await run(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    photo_url TEXT NOT NULL,
    price REAL NOT NULL,
    whatsapp_message TEXT NOT NULL DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await run(`CREATE TABLE IF NOT EXISTS configs (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL DEFAULT 'Doceria',
    whatsapp_number TEXT NOT NULL DEFAULT '',
    logo_path TEXT NOT NULL DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  const configTable = await first("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'configs'");
  if (!configTable?.sql?.includes("logo_path")) {
    await run("ALTER TABLE configs ADD COLUMN logo_path TEXT NOT NULL DEFAULT ''");
  }

  await run(
    "INSERT OR IGNORE INTO configs (id, name, whatsapp_number) VALUES (1, ?, ?)",
    [process.env.SITE_NAME || "Doceria", process.env.WHATSAPP_NUMBER || ""]
  );

  await run("CREATE INDEX IF NOT EXISTS idx_products_created_at ON products(created_at DESC)");
}
