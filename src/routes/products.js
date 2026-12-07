import { Router } from "express";
import { all, first, run } from "../db/db.js";
import {
  ImageValidationError,
  SupabaseStorageError,
  createSignedUpload,
  publicObjectUrl,
  uploadImageData
} from "../storage/supabase.js";
import {
  getCached,
  setCached,
  invalidateProducts,
  invalidateProduct,
  productListCacheKey,
  productCacheKey
} from "./cache.js";

export const productsRouter = Router();
const productImageTypes = ["image/png", "image/jpeg", "image/webp"];

function validateProductPayload(body) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const photoUrl = typeof body?.photoUrl === "string" ? body.photoUrl.trim() : "";
  const numericPrice = Number(body?.price);

  if (!name || !photoUrl) return { error: "Name and photo URL are required" };
  if (name.length > 100 || photoUrl.length > 2048) return { error: "Name or photo URL is too long" };

  let parsedUrl;
  try {
    parsedUrl = new URL(photoUrl);
  } catch {
    return { error: "Invalid photo URL" };
  }
  if (parsedUrl.protocol !== "https:" || parsedUrl.origin !== supabaseUrlForValidation()) {
    return { error: "Photo URL must use the configured Supabase Storage" };
  }
  if (!Number.isFinite(numericPrice) || numericPrice < 0 || numericPrice > 1000000) {
    return { error: "Invalid price" };
  }

  return { name, photoUrl, numericPrice, whatsappMessage: typeof body?.whatsappMessage === "string" ? body.whatsappMessage.trim().slice(0, 500) : "" };
}

function supabaseUrlForValidation() {
  try {
    return new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
  } catch {
    return "";
  }
}

productsRouter.post("/api/admin/product-upload-url", requireAdmin, async (request, response, next) => {
  try {
    const { fileName, mimeType, size } = request.body || {};
    const upload = await createSignedUpload(fileName, mimeType, size, {
      bucket: "product-images",
      prefix: "products/",
      allowedMimeTypes: productImageTypes
    });
    response.json({
      ...upload,
      url: publicObjectUrl(upload.path, "product-images")
    });
  } catch (error) {
    if (error instanceof ImageValidationError || error instanceof SupabaseStorageError) {
      return response.status(error.status || 400).json({ error: error.message });
    }
    next(error);
  }
});

productsRouter.post("/api/admin/product-upload", requireAdmin, async (request, response, next) => {
  try {
    const upload = await uploadImageData(request.body?.dataUrl, request.body?.fileName);
    response.status(201).json({ url: upload.url });
  } catch (error) {
    if (error instanceof ImageValidationError || error instanceof SupabaseStorageError) {
      return response.status(error.status || 400).json({ error: error.message });
    }
    next(error);
  }
});

productsRouter.get("/api/products", async (_request, response, next) => {
  try {
    const cacheKey = productListCacheKey();
    const cached = await getCached(cacheKey);

    if (cached) {
      return response.json(cached);
    }

    const products = await all(
      "SELECT id, name, photo_url, price, whatsapp_message, created_at, updated_at FROM products ORDER BY created_at DESC"
    );

    await setCached(cacheKey, products, 300);
    response.json(products);
  } catch (error) {
    next(error);
  }
});

productsRouter.get("/api/products/:id", async (request, response, next) => {
  try {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) return response.status(400).json({ error: "Invalid product ID" });

    const cacheKey = productCacheKey(id);
    const cached = await getCached(cacheKey);

    if (cached) return response.json(cached);

    const product = await first(
      "SELECT id, name, photo_url, price, whatsapp_message, created_at, updated_at FROM products WHERE id = ?",
      [id]
    );

    if (!product) return response.status(404).json({ error: "Product not found" });

    await setCached(cacheKey, product, 600);
    response.json(product);
  } catch (error) {
    next(error);
  }
});

export function requireAdmin(request, response, next) {
  const user = request.user;
  if (!user) return response.status(401).json({ error: "Authentication required" });
  next();
}

productsRouter.post("/api/admin/products", requireAdmin, async (request, response, next) => {
  try {
    const validated = validateProductPayload(request.body);
    if (validated.error) return response.status(400).json({ error: validated.error });
    const { name, photoUrl, numericPrice, whatsappMessage } = validated;

    const result = await run(
      "INSERT INTO products (name, photo_url, price, whatsapp_message) VALUES (?, ?, ?, ?)",
      [name.trim(), photoUrl.trim(), numericPrice, whatsappMessage?.trim() || ""]
    );

    await invalidateProducts();
    response.status(201).json({ id: result.lastRowId, name: name.trim() });
  } catch (error) {
    next(error);
  }
});

productsRouter.put("/api/admin/products/:id", requireAdmin, async (request, response, next) => {
  try {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) return response.status(400).json({ error: "Invalid product ID" });

    const validated = validateProductPayload(request.body);
    if (validated.error) return response.status(400).json({ error: validated.error });
    const { name, photoUrl, numericPrice, whatsappMessage } = validated;

    await run(
      `UPDATE products
       SET name = ?, photo_url = ?, price = ?, whatsapp_message = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [name.trim(), photoUrl.trim(), numericPrice, whatsappMessage?.trim() || "", id]
    );

    await invalidateProduct(id);
    response.json({ id, name: name.trim() });
  } catch (error) {
    next(error);
  }
});

async function deleteSupabaseProductImage(photoUrl) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey || !photoUrl) return;

  const parsedUrl = new URL(photoUrl);
  const marker = "/storage/v1/object/public/product-images/";
  const markerIndex = parsedUrl.pathname.indexOf(marker);
  if (parsedUrl.origin !== supabaseUrlForValidation() || markerIndex === -1) return;

  const objectName = decodeURIComponent(parsedUrl.pathname.slice(markerIndex + marker.length));
  if (!objectName) return;

  const deleteResponse = await fetch(`${supabaseUrl}/storage/v1/object/product-images/${encodeURIComponent(objectName)}`, {
    method: "DELETE",
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`
    }
  });

  if (!deleteResponse.ok && deleteResponse.status !== 404) {
    throw new Error("Could not delete product image");
  }
}

productsRouter.delete("/api/admin/products/:id", requireAdmin, async (request, response, next) => {
  try {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) return response.status(400).json({ error: "Invalid product ID" });

    const product = await first("SELECT photo_url FROM products WHERE id = ?", [id]);
    if (!product) return response.status(404).json({ error: "Product not found" });

    await deleteSupabaseProductImage(product.photo_url);
    await run("DELETE FROM products WHERE id = ?", [id]);
    await invalidateProduct(id);
    response.status(204).end();
  } catch (error) {
    if (error.message === "Could not delete product image") {
      return response.status(502).json({ error: "Não foi possível apagar a foto do produto" });
    }
    next(error);
  }
});
