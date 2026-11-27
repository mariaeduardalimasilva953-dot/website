import { Router } from "express";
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
    const { name, photoUrl, price, whatsappMessage } = request.body;

    if (!name?.trim() || !photoUrl?.trim()) {
      return response.status(400).json({ error: "Name and photo URL are required" });
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      return response.status(400).json({ error: "Invalid price" });
    }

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

    const { name, photoUrl, price, whatsappMessage } = request.body;
    if (!name?.trim() || !photoUrl?.trim()) {
      return response.status(400).json({ error: "Name and photo URL are required" });
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      return response.status(400).json({ error: "Invalid price" });
    }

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

productsRouter.delete("/api/admin/products/:id", requireAdmin, async (request, response, next) => {
  try {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) return response.status(400).json({ error: "Invalid product ID" });

    await run("DELETE FROM products WHERE id = ?", [id]);
    await invalidateProduct(id);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});
