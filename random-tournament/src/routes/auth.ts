import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { pool } from "../db";
import { HttpError, wrap } from "../http";
import { checkPassword, hashPassword, requireAuth, startSession } from "../auth";

const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: "Trop de tentatives, réessaie plus tard" } });
const email = z.string().trim().toLowerCase().email("Email invalide").max(254);
const password = z.string().min(8, "Mot de passe : 8 caractères minimum").max(72, "Mot de passe trop long");
const DUMMY = "$2a$11$abcdefghijklmnopqrstuuJ4dG1kqz1wU0t0cXnT0xQWfGJxX8wGe";

export const authRouter = Router();

authRouter.get("/me", (req, res) => {
  res.json({ user: req.user ?? null });
});

authRouter.post("/register", limiter, wrap(async (req, res) => {
  const body = z.object({ email, password }).parse(req.body);
  const reserved = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (reserved && body.email === reserved) throw new HttpError(409, "Cette adresse n'est pas disponible");
  try {
    const { rows } = await pool.query("INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, role", [body.email, await hashPassword(body.password)]);
    await startSession(res, rows[0].id);
    res.status(201).json({ user: rows[0] });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpError(409, "Un compte existe déjà avec cet email");
    throw e;
  }
}));

authRouter.post("/login", limiter, wrap(async (req, res) => {
  const body = z.object({ email, password: z.string().min(1).max(72) }).parse(req.body);
  const { rows } = await pool.query("SELECT id, email, role, password_hash FROM users WHERE lower(email) = $1", [body.email]);
  const ok = await checkPassword(body.password, rows[0]?.password_hash ?? DUMMY);
  if (!rows[0] || !ok) throw new HttpError(401, "Email ou mot de passe incorrect");
  await startSession(res, rows[0].id);
  res.json({ user: { id: rows[0].id, email: rows[0].email, role: rows[0].role } });
}));

authRouter.post("/logout", wrap(async (req, res) => {
  if (req.sessionHash) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [req.sessionHash]);
  res.clearCookie("sid", { path: "/" });
  res.json({ ok: true });
}));

authRouter.post("/change-password", requireAuth, limiter, wrap(async (req, res) => {
  const body = z.object({ current: z.string().min(1).max(72), next: password }).parse(req.body);
  const { rows } = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.user!.id]);
  if (!(await checkPassword(body.current, rows[0].password_hash))) throw new HttpError(403, "Mot de passe actuel incorrect");
  await pool.query("UPDATE users SET password_hash = $2 WHERE id = $1", [req.user!.id, await hashPassword(body.next)]);
  await pool.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [req.user!.id, req.sessionHash]);
  res.json({ ok: true });
}));
