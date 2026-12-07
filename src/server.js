import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./db/migrate.js";
import { attachUser, authRouter } from "./routes/auth.js";
import { configRouter } from "./routes/config.js";
import { productsRouter } from "./routes/products.js";
import { salesRouter } from "./routes/sales.js";
import { uploadsRouter } from "./routes/uploads.js";

const app = express();
const port = Number(process.env.PORT) || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.join(__dirname, "..", "public");
let supabaseOrigin = "";
try {
  supabaseOrigin = new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
} catch {
  // Supabase is optional until an image is configured or uploaded.
}

let migrationPromise;

async function ensureDatabaseInitialized() {
  if (!migrationPromise) {
    migrationPromise = migrate().catch((error) => {
      migrationPromise = null;
      throw error;
    });
  }

  await migrationPromise;
}

app.disable("x-powered-by");
app.use((request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  response.setHeader("Content-Security-Policy", `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' https://*.supabase.co ${supabaseOrigin} blob: data:; script-src 'self'; style-src 'self'; connect-src 'self' ${supabaseOrigin}; font-src 'self'`);

  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && request.path.startsWith("/api/")) {
    const origin = request.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== request.headers.host) {
          return response.status(403).json({ error: "Cross-origin request rejected" });
        }
      } catch {
        return response.status(403).json({ error: "Invalid request origin" });
      }
    }
  }
  next();
});
app.use(express.json({ limit: "8mb" }));
app.use(cookieParser());
app.use(attachUser);
app.use(express.static(publicDirectory));

app.get(["/health", "/api/health"], (_request, response) => {
  response.json({ status: "ok" });
});

// Initialize the database once per warm function instance before API routes.
app.use("/api", async (_request, _response, next) => {
  try {
    await ensureDatabaseInitialized();
    next();
  } catch (error) {
    console.error("Database initialization failed:", error);
    next(error);
  }
});

app.use(authRouter);
app.use(configRouter);
app.use(productsRouter);
app.use(salesRouter);
app.use(uploadsRouter);

app.get("/admin", (_request, response) => {
  response.sendFile(path.join(publicDirectory, "admin.html"));
});

app.use((request, response) => {
  if (request.path.startsWith("/api/")) {
    return response.status(404).json({ error: "Route not found" });
  }

  response.status(404).send("Página não encontrada");
});

app.use((error, _request, response, _next) => {
  if (error?.type === "entity.too.large") {
    return response.status(413).json({ error: "Request body too large" });
  }
  if (error instanceof SyntaxError && "body" in error) {
    return response.status(400).json({ error: "Invalid JSON body" });
  }
  console.error(error);
  response.status(500).json({ error: "Internal server error" });
});

async function start() {
  try {
    await migrate();
    app.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start();
}

export default app;
