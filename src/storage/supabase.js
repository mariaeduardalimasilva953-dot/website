import { randomUUID } from "node:crypto";

export const BRAND_BUCKET = "site-branding";
export const BRAND_LOGO_PREFIX = "logos/";
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

export class SupabaseStorageError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "SupabaseStorageError";
    this.status = status;
  }
}

export class ImageValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ImageValidationError";
  }
}

function getSupabaseUrl() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
  if (!url) {
    throw new SupabaseStorageError("Configure SUPABASE_URL no ambiente do servidor.", 500);
  }
  return url;
}

function getSupabaseSettings() {
  const url = getSupabaseUrl();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceRoleKey) {
    throw new SupabaseStorageError(
      "Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor.",
      500
    );
  }

  return { url, serviceRoleKey };
}

async function storageRequest(path, options = {}) {
  const { url, serviceRoleKey } = getSupabaseSettings();
  let response;

  try {
    response = await fetch(`${url}/storage/v1${path}`, {
      ...options,
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        ...options.headers
      }
    });
  } catch (error) {
    throw new SupabaseStorageError(`Não foi possível conectar ao Supabase Storage: ${error.message}`);
  }

  if (!response.ok) {
    const details = await response.text();
    let responseError;
    try {
      responseError = JSON.parse(details);
    } catch {
      responseError = null;
    }
    if (
      response.status === 400 &&
      String(responseError?.statusCode) === "404" &&
      ["NoSuchBucket", "NoSuchKey"].includes(responseError?.code)
    ) {
      throw new SupabaseStorageError("Storage object not found (HTTP 404).", 404);
    }
    if (response.status !== 404 && response.status !== 409 && responseError?.code !== "NoSuchKey") {
      console.error("Supabase Storage request failed:", response.status, details);
    }
    if (response.status === 401 || response.status === 403) {
      throw new SupabaseStorageError(
        "O Supabase Storage recusou a operação. Confira a SUPABASE_SERVICE_ROLE_KEY configurada no servidor."
      );
    }
    throw new SupabaseStorageError(`Falha no Supabase Storage (HTTP ${response.status}).`);
  }

  return response;
}

export function parseImageDataUrl(dataUrl, allowedMimeTypes = IMAGE_MIME_TYPES) {
  const match = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl || "");
  if (!match || !allowedMimeTypes.includes(match[1])) {
    throw new ImageValidationError("Formato inválido. Use uma imagem PNG, JPG, WEBP ou SVG.");
  }

  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length) throw new ImageValidationError("O arquivo de imagem está vazio.");
  if (buffer.length > MAX_IMAGE_SIZE) {
    throw new ImageValidationError("A imagem deve ter no máximo 5 MB.");
  }

  const mimeType = match[1];
  const isPng = mimeType === "image/png" && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = mimeType === "image/jpeg" && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  const isWebp = mimeType === "image/webp" &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";
  const svg = mimeType === "image/svg+xml" ? buffer.toString("utf8") : "";
  const isSvg = mimeType === "image/svg+xml" &&
    /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(svg) &&
    !/<(?:script|foreignObject|iframe|object|embed)\b|\son[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:javascript:|data:)|<!DOCTYPE|<!ENTITY/i.test(svg);

  if (!isPng && !isJpeg && !isWebp && !isSvg) {
    throw new ImageValidationError("O conteúdo do arquivo não corresponde a uma imagem válida.");
  }

  const extension = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg"
  }[mimeType];

  return { buffer, mimeType, extension };
}

export function validateImageMetadata(mimeType, size) {
  if (!IMAGE_MIME_TYPES.includes(mimeType)) {
    throw new ImageValidationError("Formato inválido. Use uma imagem PNG, JPG, WEBP ou SVG.");
  }
  if (!Number.isInteger(size) || size < 1 || size > MAX_IMAGE_SIZE) {
    throw new ImageValidationError("A imagem deve ter entre 1 byte e 5 MB.");
  }
}

function objectPath(fileName, prefix = "") {
  const safeName = (fileName || "imagem")
    .replace(/[^a-zA-Z0-9.-]/g, "-")
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .slice(0, 80) || "imagem";
  const extension = /\.(png|jpg|webp|svg)$/i.exec(fileName || "")?.[1]?.toLowerCase();
  const suffix = extension ? `.${extension}` : "";
  return `${prefix}${Date.now()}-${randomUUID()}-${safeName}${suffix}`;
}

export async function ensurePublicBucket(bucket, allowedMimeTypes, fileSizeLimit = MAX_IMAGE_SIZE) {
  const path = `/bucket/${encodeURIComponent(bucket)}`;
  const existing = await storageRequest(path, { method: "GET" }).catch(async (error) => {
    if (!(error instanceof SupabaseStorageError) || !error.message.includes("HTTP 404")) throw error;
    return null;
  });

  if (existing) {
    const info = await existing.json();
    if (
      info.public &&
      Number(info.file_size_limit) === fileSizeLimit &&
      JSON.stringify(info.allowed_mime_types || []) === JSON.stringify(allowedMimeTypes)
    ) return;
    await storageRequest(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ public: true, file_size_limit: fileSizeLimit, allowed_mime_types: allowedMimeTypes })
    });
    return;
  }

  try {
    await storageRequest("/bucket", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: fileSizeLimit,
        allowed_mime_types: allowedMimeTypes
      })
    });
  } catch (error) {
    if (!(error instanceof SupabaseStorageError) || !error.message.includes("HTTP 409")) throw error;
    await ensurePublicBucket(bucket, allowedMimeTypes, fileSizeLimit);
  }
}

export async function createSignedUpload(fileName, mimeType, size, {
  bucket = BRAND_BUCKET,
  prefix = BRAND_LOGO_PREFIX,
  allowedMimeTypes = IMAGE_MIME_TYPES
} = {}) {
  validateImageMetadata(mimeType, size);
  await ensurePublicBucket(bucket, allowedMimeTypes);

  const extension = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg"
  }[mimeType];
  const cleanFileName = typeof fileName === "string" ? fileName.replace(/\.[^.]+$/, "") : "imagem";
  const path = objectPath(`${cleanFileName}.${extension}`, prefix);
  const response = await storageRequest(`/object/upload/sign/${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upsert: false })
  });
  const result = await response.json();
  const signedUrl = result.signedURL || result.url;
  if (typeof signedUrl !== "string" || !signedUrl) {
    throw new SupabaseStorageError("O Supabase não retornou uma URL de upload assinada.");
  }

  const url = getSupabaseUrl();
  const uploadUrl = signedUrl.startsWith("http")
    ? signedUrl
    : `${url}/storage/v1/${signedUrl.replace(/^\/?(?:storage\/v1\/)?/, "")}`;
  return { path, uploadUrl };
}

export async function uploadImageData(dataUrl, fileName, {
  bucket = "product-images",
  prefix = "products/",
  allowedMimeTypes = ["image/png", "image/jpeg", "image/webp"]
} = {}) {
  const { buffer, mimeType } = parseImageDataUrl(dataUrl, allowedMimeTypes);
  const upload = await createSignedUpload(fileName, mimeType, buffer.length, {
    bucket,
    prefix,
    allowedMimeTypes
  });

  let response;
  try {
    response = await fetch(upload.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": mimeType, "x-upsert": "false" },
      body: buffer
    });
  } catch (error) {
    throw new SupabaseStorageError(`Não foi possível enviar a imagem ao Supabase Storage: ${error.message}`);
  }
  if (!response.ok) {
    const details = await response.text();
    console.error("Supabase signed image upload failed:", response.status, details);
    throw new SupabaseStorageError(`Falha no envio da imagem ao Supabase Storage (HTTP ${response.status}).`);
  }

  await confirmUploadedObject(upload.path, mimeType, bucket);
  return { path: upload.path, url: publicObjectUrl(upload.path, bucket) };
}

export async function confirmUploadedObject(path, expectedMimeType, bucket = BRAND_BUCKET) {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const response = await storageRequest(`/object/${encodeURIComponent(bucket)}/${encodedPath}`, { method: "GET" });
  const contentType = response.headers.get("content-type")?.split(";")[0];
  if (contentType !== expectedMimeType) {
    throw new ImageValidationError("O formato do arquivo enviado não corresponde ao formato selecionado.");
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_IMAGE_SIZE) {
    throw new ImageValidationError("A imagem deve ter no máximo 5 MB.");
  }
  parseImageDataUrl(`data:${expectedMimeType};base64,${buffer.toString("base64")}`, [expectedMimeType]);
}

export async function deleteStorageObject(path, bucket = BRAND_BUCKET) {
  if (!path || path.split("/").some((part) => !part || part === "." || part === "..")) return;
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  try {
    await storageRequest(`/object/${encodeURIComponent(bucket)}/${encodedPath}`, { method: "DELETE" });
  } catch (error) {
    if (error instanceof SupabaseStorageError && error.status === 404) return;
    throw error;
  }
}

export function publicObjectUrl(path, bucket = BRAND_BUCKET) {
  if (!path) return "";
  const url = getSupabaseUrl();
  return `${url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
