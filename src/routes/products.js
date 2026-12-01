import { Router } from "express";
import { randomUUID } from "node:crypto";
import { all, first, run } from "../db/db.js";
import {
  getCached,
  setCached,
  invalidateProducts,
  invalidateProduct,
  productListCacheKey,
  productCacheKey
} from "./cache.js";

export const productsRouter = Router();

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

productsRouter.post("/api/admin/product-upload", requireAdmin, async (request, response, next) => {
  try {
    const { fileName, dataUrl } = request.body;
    const match = /^data:(image\/png|image\/jpeg|image\/webp);base64,(.+)$/.exec(dataUrl || "");

    if (!match) return response.status(400).json({ error: "Formato de imagem inválido" });

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) {
      return response.status(500).json({ error: "Configuração do Supabase não encontrada" });
    }

    const extension = match[1].split("/")[1].replace("jpeg", "jpg");
    const safeName = (fileName || "produto")
      .replace(/[^a-zA-Z0-9.-]/g, "-")
      .replace(/\.[^.]+$/, "")
      .toLowerCase();
    const objectName = `${Date.now()}-${randomUUID()}-${safeName}.${extension}`;
    const buffer = Buffer.from(match[2], "base64");

    const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    const isWebp = buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if ((match[1] === "image/png" && !isPng) || (match[1] === "image/jpeg" && !isJpeg) || (match[1] === "image/webp" && !isWebp)) {
      return response.status(400).json({ error: "O conteúdo do arquivo não corresponde à imagem informada" });
    }

    if (buffer.length > 5 * 1024 * 1024) {
      return response.status(400).json({ error: "A imagem deve ter no máximo 5 MB" });
    }

    const uploadResponse = await fetch(`${supabaseUrl}/storage/v1/object/product-images/${objectName}`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": match[1],
        "x-upsert": "true"
      },
      body: buffer
    });

    if (!uploadResponse.ok) {
      const details = await uploadResponse.text();
      console.error("Supabase upload failed:", details);
      if (uploadResponse.status === 403) {
        return response.status(502).json({
          error: "Envio bloqueado pelo Supabase. Configure uma chave de serviço válida"
        });
      }
      return response.status(502).json({ error: "Não foi possível enviar a imagem" });
    }

    response.status(201).json({
      url: `${supabaseUrl}/storage/v1/object/public/product-images/${objectName}`
    });
  } catch (error) {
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
