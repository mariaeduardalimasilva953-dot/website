import { Router } from "express";
import { randomUUID } from "node:crypto";

export const uploadsRouter = Router();

const BUCKET_NAME = "fotos";
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);
const MIME_TYPES = [...IMAGE_TYPES.keys()];
let bucketPromise;

function requireAdmin(request, response, next) {
  if (!request.user) {
    return response.status(401).json({ error: "Authentication required" });
  }
  next();
}

function getSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!rawUrl || !serviceRoleKey) {
    throw new Error("Supabase Storage is not configured on the server.");
  }

  const url = new URL(rawUrl);
  if (url.protocol !== "https:") {
    throw new Error("The Supabase URL must use HTTPS.");
  }

  return { baseUrl: url.origin, serviceRoleKey };
}

function storageHeaders(serviceRoleKey, extra = {}) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    ...extra
  };
}

async function ensurePublicBucket(baseUrl, serviceRoleKey) {
  if (!bucketPromise) {
    bucketPromise = (async () => {
      const headers = storageHeaders(serviceRoleKey);
      const bucketUrl = `${baseUrl}/storage/v1/bucket/${BUCKET_NAME}`;
      let response = await fetch(bucketUrl, { headers });
      let bucket = response.ok ? await response.json().catch(() => ({})) : null;
      let missingBucket = response.status === 404;

      if (!response.ok && response.status === 400) {
        const detail = await response.clone().text().catch(() => "");
        missingBucket = detail.includes("NoSuchBucket") || detail.includes("Bucket not found");
      }

      // Supabase Storage may return HTTP 400 (not 404) for a missing bucket.
      if (missingBucket) {
        response = await fetch(`${baseUrl}/storage/v1/bucket`, {
          method: "POST",
          headers: storageHeaders(serviceRoleKey, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            id: BUCKET_NAME,
            name: BUCKET_NAME,
            public: true,
            file_size_limit: MAX_FILE_SIZE,
            allowed_mime_types: MIME_TYPES
          })
        });

        if (response.status === 409) {
          response = await fetch(bucketUrl, { headers });
        }
        bucket = response.ok ? await response.json().catch(() => ({})) : null;
      }

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`Could not prepare Supabase bucket (${response.status}): ${detail.slice(0, 300)}`);
      }

      bucket ??= await response.json().catch(() => ({}));
      if (bucket.public !== true) {
        const update = await fetch(bucketUrl, {
          method: "PUT",
          headers: storageHeaders(serviceRoleKey, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            public: true,
            file_size_limit: MAX_FILE_SIZE,
            allowed_mime_types: MIME_TYPES
          })
        });

        if (!update.ok) {
          const detail = await update.text().catch(() => "");
          throw new Error(`Could not configure public product images (${update.status}): ${detail.slice(0, 300)}`);
        }
      }
    })().catch((error) => {
      bucketPromise = null;
      throw error;
    });
  }

  await bucketPromise;
}

function hasValidImageSignature(buffer, mimeType) {
  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === "image/webp") {
    return buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

uploadsRouter.post(
  "/api/admin/uploads",
  requireAdmin,
  (request, response, next) => {
    expressRawImage(request, response, next);
  },
  async (request, response, next) => {
    try {
      const mimeType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      const extension = IMAGE_TYPES.get(mimeType);
      const file = request.body;

      if (!extension) {
        return response.status(415).json({ error: "Envie uma imagem JPG, PNG ou WebP." });
      }
      if (!Buffer.isBuffer(file) || file.length === 0) {
        return response.status(400).json({ error: "Selecione uma imagem para enviar." });
      }
      if (file.length > MAX_FILE_SIZE) {
        return response.status(413).json({ error: "A imagem deve ter no máximo 8 MB." });
      }
      if (!hasValidImageSignature(file, mimeType)) {
        return response.status(415).json({ error: "O arquivo não corresponde a uma imagem válida." });
      }

      const { baseUrl, serviceRoleKey } = getSupabaseConfig();
      await ensurePublicBucket(baseUrl, serviceRoleKey);

      const objectPath = `produtos/${randomUUID()}.${extension}`;
      const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
      const upload = await fetch(`${baseUrl}/storage/v1/object/${BUCKET_NAME}/${encodedPath}`, {
        method: "POST",
        headers: storageHeaders(serviceRoleKey, {
          "Content-Type": mimeType,
          "Cache-Control": "max-age=3600",
          "x-upsert": "false"
        }),
        body: file
      });

      if (!upload.ok) {
        const detail = await upload.text().catch(() => "");
        console.error("Supabase image upload failed:", upload.status, detail.slice(0, 300));
        return response.status(502).json({ error: "O Supabase não conseguiu salvar a imagem. Tente novamente." });
      }

      response.status(201).json({
        path: objectPath,
        photoUrl: `${baseUrl}/storage/v1/object/public/${BUCKET_NAME}/${encodedPath}`
      });
    } catch (error) {
      next(error);
    }
  }
);

// express.raw is used so image bytes are never parsed as JSON or converted to text.
import { raw as expressRaw } from "express";
const expressRawImage = expressRaw({ type: MIME_TYPES, limit: MAX_FILE_SIZE });
