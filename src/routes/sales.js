import { randomUUID } from "node:crypto";
import { Router } from "express";
import { all } from "../db/db.js";
import { clearSales, getSales, saveSale } from "./cache.js";

export const salesRouter = Router();

function requireAdmin(request, response, next) {
  if (!request.user) return response.status(401).json({ error: "Authentication required" });
  next();
}

salesRouter.post("/api/sales", async (request, response, next) => {
  const requestedItems = request.body?.items;
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > 50) {
    return response.status(400).json({ error: "O pedido precisa ter entre 1 e 50 produtos" });
  }

  const quantities = new Map();
  for (const item of requestedItems) {
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(productId) || productId < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return response.status(400).json({ error: "Produto ou quantidade inválida" });
    }
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    if (quantities.get(productId) > 99) {
      return response.status(400).json({ error: "A quantidade máxima por produto é 99" });
    }
  }

  try {
    const productIds = [...quantities.keys()];
    const placeholders = productIds.map(() => "?").join(", ");
    const products = await all(
      `SELECT id, name, price FROM products WHERE id IN (${placeholders})`,
      productIds
    );
    if (products.length !== productIds.length) {
      return response.status(400).json({ error: "Um ou mais produtos não estão mais disponíveis" });
    }

    const productsById = new Map(products.map((product) => [Number(product.id), product]));
    const items = productIds.map((productId) => {
      const product = productsById.get(productId);
      const unitPriceCents = Math.round(Number(product.price) * 100);
      const quantity = quantities.get(productId);
      const subtotalCents = unitPriceCents * quantity;
      return {
        productId,
        name: product.name,
        unitPrice: unitPriceCents / 100,
        quantity,
        subtotal: subtotalCents / 100,
        subtotalCents
      };
    });
    const totalCents = items.reduce((total, item) => total + item.subtotalCents, 0);
    const sale = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      items: items.map(({ subtotalCents, ...item }) => item),
      total: totalCents / 100
    };

    try {
      await saveSale(sale);
    } catch (error) {
      console.error("Could not save sale to Redis:", error.message);
      return response.status(503).json({ error: "Não foi possível registrar a venda. A sacola foi mantida." });
    }

    response.status(201).json({ saleId: sale.id, total: sale.total });
  } catch (error) {
    next(error);
  }
});

salesRouter.get("/api/admin/sales", requireAdmin, async (_request, response) => {
  try {
    response.json({ sales: await getSales() });
  } catch (error) {
    console.error("Could not read sales from Redis:", error.message);
    response.status(503).json({ error: "Não foi possível carregar as vendas do Redis" });
  }
});

salesRouter.delete("/api/admin/sales", requireAdmin, async (_request, response) => {
  try {
    await clearSales();
    response.status(204).end();
  } catch (error) {
    console.error("Could not clear sales in Redis:", error.message);
    response.status(503).json({ error: "Não foi possível excluir os dados de vendas" });
  }
});