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

export function attachUser(request, _response, next) {
  const cookie = request.cookies?.[cookieName];
  const header = request.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const token = cookie || bearer;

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
  try {
    const existing = await first("SELECT COUNT(*) AS count FROM users");
    if (Number(existing?.count || 0) > 0) {
      return response.status(409).json({ error: "An administrator already exists" });
    }

    const { email, password } = request.body;
    if (!email?.trim() || !password || password.length < 8) {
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
  try {
    const { email, password } = request.body;
    if (!email?.trim() || !password) {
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
  response.clearCookie(cookieName);
  response.status(204).end();
});
