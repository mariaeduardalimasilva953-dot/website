import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { first, run } from "../db/db.js";

export const authRouter = Router();

if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET must be set in production.");
}

const jwtSecret = process.env.JWT_SECRET || randomBytes(32).toString("hex");
const cookieName = "admin_session";
const loginAttempts = new Map();

function isRateLimited(key, limit = 10, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

export function attachUser(request, _response, next) {
  const token = request.cookies?.[cookieName];

  if (!token) {
    request.user = null;
    return next();
  }

  try {
    request.user = jwt.verify(token, jwtSecret);
  } catch {
    request.user = null;
  }
  next();
}

function setSession(response, user) {
  const token = jwt.sign({ id: user.id, email: user.email }, jwtSecret, { expiresIn: "7d" });
  response.cookie(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  return token;
}

authRouter.get("/api/auth/status", async (_request, response, next) => {
  try {
    const userCount = await first("SELECT COUNT(*) AS count FROM users");
    response.json({
      needsSetup: Number(userCount?.count || 0) === 0,
      authenticated: Boolean(_request.user)
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/api/auth/setup", async (request, response, next) => {
  if (isRateLimited(`setup:${request.ip}`, 5, 30 * 60 * 1000)) {
    return response.status(429).json({ error: "Muitas tentativas. Aguarde antes de tentar novamente." });
  }
  try {
    const existing = await first("SELECT COUNT(*) AS count FROM users");
    if (Number(existing?.count || 0) > 0) {
      return response.status(409).json({ error: "An administrator already exists" });
    }

    const { email, password } = request.body;
    if (!email?.trim() || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 8 || password.length > 128) {
      return response.status(400).json({ error: "Use a valid email and a password with at least 8 characters" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await run("INSERT INTO users (email, password_hash) VALUES (?, ?)", [email.trim().toLowerCase(), passwordHash]);

    const user = { id: result.lastRowId, email: email.trim().toLowerCase() };
    setSession(response, user);
    response.status(201).json({ user: { id: user.id, email: user.email } });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return response.status(409).json({ error: "Email already registered" });
    }
    next(error);
  }
});

authRouter.post("/api/auth/login", async (request, response, next) => {
  const key = `${request.ip}:${String(request.body?.email || "").toLowerCase()}`;
  if (isRateLimited(key, 10)) {
    return response.status(429).json({ error: "Muitas tentativas. Aguarde alguns minutos." });
  }
  try {
    const { email, password } = request.body;
    if (!email?.trim() || email.length > 254 || !password || password.length > 128) {
      return response.status(400).json({ error: "Email and password are required" });
    }

    const user = await first("SELECT id, email, password_hash FROM users WHERE email = ?", [email.trim().toLowerCase()]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ error: "Invalid email or password" });
    }

    setSession(response, user);
    response.json({ user: { id: user.id, email: user.email } });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/api/auth/logout", (_request, response) => {
  response.clearCookie(cookieName, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  response.status(204).end();
});
