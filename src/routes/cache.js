import { Redis } from "@upstash/redis";

const redis = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN
    })
  : null;

const productCachePrefix = "products:v1";
const configCacheKey = "site-config:v1";
const salesListKey = "sales:v1:orders";

export async function getCached(key) {
  if (!redis) return null;

  try {
    return await redis.get(key);
  } catch (error) {
    console.error("Redis read failed:", error.message);
    return null;
  }
}

export async function setCached(key, value, seconds = 300) {
  if (!redis) return;

  try {
    await redis.set(key, value, { ex: seconds });
  } catch (error) {
    console.error("Redis write failed:", error.message);
  }
}

export async function invalidateProducts() {
  if (!redis) return;

  try {
    await redis.del(`${productCachePrefix}:all`);
  } catch (error) {
    console.error("Redis invalidation failed:", error.message);
  }
}

export async function invalidateProduct(id) {
  if (!redis) return;

  try {
    await redis.del(`${productCachePrefix}:all`, `${productCachePrefix}:${id}`);
  } catch (error) {
    console.error("Redis invalidation failed:", error.message);
  }
}

export async function invalidateConfig() {
  if (!redis) return;

  try {
    await redis.del(configCacheKey);
  } catch (error) {
    console.error("Redis config invalidation failed:", error.message);
  }
}

export function siteConfigCacheKey() {
  return configCacheKey;
}

export function productListCacheKey() {
  return `${productCachePrefix}:all`;
}

export function productCacheKey(id) {
  return `${productCachePrefix}:${id}`;
}

export async function saveSale(sale) {
  if (!redis) throw new Error("Upstash Redis is not configured");
  await redis.lpush(salesListKey, JSON.stringify(sale));
}

export async function getSales() {
  if (!redis) throw new Error("Upstash Redis is not configured");
  const records = await redis.lrange(salesListKey, 0, -1);
  return records.map((record) => typeof record === "string" ? JSON.parse(record) : record);
}

export async function clearSales() {
  if (!redis) throw new Error("Upstash Redis is not configured");
  await redis.del(salesListKey);
}
