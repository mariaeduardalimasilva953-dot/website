import { Router } from "express";
import { first, run } from "../db/db.js";
import { getCached, setCached, invalidateConfig } from "./cache.js";

export const configRouter = Router();

configRouter.get("/api/config", async (_request, response, next) => {
  try {
    const cached = await getCached("site-config:v1");
    if (cached) return response.json(cached);

    const config = await first("SELECT name, whatsapp_number FROM configs WHERE id = 1");
    const publicConfig = config || { name: "Doceria", whatsapp_number: "" };
    await setCached("site-config:v1", publicConfig, 900);
    response.json(publicConfig);
  } catch (error) {
    next(error);
  }
});

configRouter.get("/api/admin/config", async (request, response, next) => {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });

  try {
    const config = await first("SELECT name, whatsapp_number FROM configs WHERE id = 1");
    response.json(config || { name: "Doceria", whatsapp_number: "" });
  } catch (error) {
    next(error);
  }
});

configRouter.put("/api/admin/config", async (request, response, next) => {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });

  try {
    const { name, whatsappNumber } = request.body;
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const digitsOnlyNumber = typeof whatsappNumber === "string"
      ? whatsappNumber.replace(/\D/g, "")
      : null;
    const normalizedNumber = digitsOnlyNumber !== null && [10, 11].includes(digitsOnlyNumber.length)
      ? `55${digitsOnlyNumber}`
      : digitsOnlyNumber;

    if (!normalizedName || normalizedName.length > 100) {
      return response.status(400).json({ error: "O nome deve ter entre 1 e 100 caracteres" });
    }
    if (normalizedNumber === null || (normalizedNumber && (normalizedNumber.length < 12 || normalizedNumber.length > 15))) {
      return response.status(400).json({ error: "Informe um número de WhatsApp válido com DDD" });
    }

    await run(
      "UPDATE configs SET name = ?, whatsapp_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1",
      [normalizedName, normalizedNumber]
    );
    await invalidateConfig();
    response.json({ name: normalizedName, whatsapp_number: normalizedNumber });
  } catch (error) {
    next(error);
  }
});