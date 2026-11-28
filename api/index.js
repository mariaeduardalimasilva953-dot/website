import app from "../src/server.js";
import { migrate } from "../src/db/migrate.js";

let migrationPromise;

async function ensureInitialized() {
  if (!migrationPromise) {
    migrationPromise = migrate().catch((error) => {
      migrationPromise = null;
      throw error;
    });
  }

  await migrationPromise;
}


export default async function handler(request, response) {
  try {
    await ensureInitialized();
  } catch (error) {
    console.error("Vercel function initialization failed:", error);
    return response.status(500).json({ error: "Application initialization failed" });
  }

  return app(request, response);
}
