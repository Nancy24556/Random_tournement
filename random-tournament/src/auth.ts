import type { Request, Response, NextFunction } from "express";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db";
import { HttpError } from "./http";

export type AuthUser = { id: string; email: string; role: "USER" | "SUPER_ADMIN" };

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
    sessionHash?: string;
  }
}

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
const SESSION_DAYS = 14;

export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {}
  }
  return out;
}

export async function userFromCookie(header?: string): Promise<{ user: AuthUser; hash: string } | null> {
  const token = parseCookies(header).sid;
  if (!token || token.length > 100) return null;
  const hash = sha(token);
  const { rows } = await pool.query(
    "SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
    [hash]
  );
  return rows[0] ? { user: rows[0] as AuthUser, hash } : null;
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const found = await userFromCookie(req.headers.cookie);
    if (found) {
      req.user = found.user;
      req.sessionHash = found.hash;
    }
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, "Connexion requise"));
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, "Connexion requise"));
  if (req.user.role !== "SUPER_ADMIN") return next(new HttpError(403, "Accès réservé au Super Admin"));
  next();
}

export async function startSession(res: Response, userId: string) {
  const token = newToken();
  await pool.query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' days')::interval)", [
    userId,
    sha(token),
    String(SESSION_DAYS),
  ]);
  res.cookie("sid", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_DAYS * 86_400_000,
    path: "/",
  });
}

export const hashPassword = (p: string) => bcrypt.hash(p, 11);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);

export async function bootstrapAdmin() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!email) return;
  const existing = await pool.query("SELECT id FROM users WHERE lower(email) = lower($1)", [email]);
  if (existing.rows[0]) {
    await pool.query("UPDATE users SET role = 'SUPER_ADMIN' WHERE id = $1", [existing.rows[0].id]);
    return;
  }
  if (!password || password.length < 12) {
    console.warn("SUPER_ADMIN_PASSWORD absent ou trop court (12 caractères minimum) : Super Admin non créé");
    return;
  }
  await pool.query("INSERT INTO users (email, password_hash, email_verified_at, role) VALUES ($1, $2, now(), 'SUPER_ADMIN')", [
    email,
    await hashPassword(password),
  ]);
}
