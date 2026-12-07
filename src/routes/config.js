import { Router } from "express";
import { first, run } from "../db/db.js";
import { invalidateConfig } from "./cache.js";
import {
  BRAND_BUCKET,
  BRAND_LOGO_PREFIX,
  IMAGE_MIME_TYPES,
  ImageValidationError,
  SupabaseStorageError,
  confirmUploadedObject,
  createSignedUpload,
  deleteStorageObject,
  publicObjectUrl
} from "../storage/supabase.js";

export const configRouter = Router();

configRouter.get("/api/config", async (_request, response, next) => {
  try {
    response.set("Cache-Control", "no-store");
    const config = await first("SELECT name, whatsapp_number, logo_path FROM configs WHERE id = 1");
    const publicConfig = config || { name: "Doceria", whatsapp_number: "", logo_path: "" };
    publicConfig.logo_url = publicObjectUrl(publicConfig.logo_path);
    delete publicConfig.logo_path;
    response.json(publicConfig);
  } catch (error) {
    next(error);
  }
});

configRouter.get("/api/admin/config", async (request, response, next) => {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });

  try {
    const config = await first("SELECT name, whatsapp_number, logo_path FROM configs WHERE id = 1");
    const adminConfig = config || { name: "Doceria", whatsapp_number: "", logo_path: "" };
    adminConfig.logo_url = publicObjectUrl(adminConfig.logo_path);
    response.json(adminConfig);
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

configRouter.post("/api/admin/logo/upload-url", async (request, response, next) => {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });

  try {
    const { fileName, mimeType, size } = request.body || {};
    const upload = await createSignedUpload(fileName, mimeType, size, {
      bucket: BRAND_BUCKET,
      prefix: BRAND_LOGO_PREFIX,
      allowedMimeTypes: IMAGE_MIME_TYPES
    });
    response.json(upload);
  } catch (error) {
    if (error instanceof ImageValidationError || error instanceof SupabaseStorageError) {
      return response.status(error.status || 400).json({ error: error.message });
    }
    next(error);
  }
});

configRouter.post("/api/admin/logo", async (request, response, next) => {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });

  try {
    const path = request.body?.path;
    if (
      typeof path !== "string" ||
      !path.startsWith(BRAND_LOGO_PREFIX) ||
      !/^logos\/[0-9]+-[0-9a-f-]+-[a-z0-9.-]+\.(?:png|jpg|webp|svg)$/i.test(path)
    ) {
      return response.status(400).json({ error: "Caminho da imagem inválido." });
    }

    const extension = path.split(".").at(-1).toLowerCase();
    const mimeType = {
      png: "image/png",
      jpg: "image/jpeg",
      webp: "image/webp",
      svg: "image/svg+xml"
    }[extension];
    try {
      await confirmUploadedObject(path, mimeType, BRAND_BUCKET);
    } catch (error) {
      if (error instanceof ImageValidationError) {
        try {
          await deleteStorageObject(path, BRAND_BUCKET);
        } catch (cleanupError) {
          console.error("Could not remove invalid logo from Supabase Storage:", cleanupError.message);
        }
        return response.status(400).json({ error: error.message });
      }
      throw error;
    }
    const previous = await first("SELECT logo_path FROM configs WHERE id = 1");
    try {
      await run(
        "UPDATE configs SET logo_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1",
        [path]
      );
    } catch (error) {
      try {
        await deleteStorageObject(path, BRAND_BUCKET);
      } catch (cleanupError) {
        console.error("Could not remove unreferenced logo from Supabase Storage:", cleanupError.message);
      }
      throw error;
    }

    await invalidateConfig();
    if (
      previous?.logo_path &&
      previous.logo_path.startsWith(BRAND_LOGO_PREFIX) &&
      previous.logo_path !== path
    ) {
      try {
        await deleteStorageObject(previous.logo_path, BRAND_BUCKET);
      } catch (error) {
        console.error("Could not remove previous logo from Supabase Storage:", error.message);
      }
    }

    response.status(200).json({ logo_url: publicObjectUrl(path, BRAND_BUCKET) });
  } catch (error) {
    if (error instanceof SupabaseStorageError) {
      return response.status(error.status || 502).json({ error: error.message });
    }
    next(error);
  }
});