import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool, tx } from "../db";
import { HttpError, uid, wrap } from "../http";
import { requireAdmin } from "../auth";
import { notify } from "../ws";

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const reason = z.object({ reason: z.string().trim().min(5, "Motif obligatoire (5 caractères minimum)").max(300) });

async function audit(c: PoolClient, adminId: string, tid: string | null, action: string, before: unknown, after: unknown, why: string | null) {
  await c.query("INSERT INTO admin_audit_log (admin_id, tournament_id, action, before_state, after_state, reason) VALUES ($1, $2, $3, $4, $5, $6)", [
    adminId, tid, action, JSON.stringify(before), JSON.stringify(after), why,
  ]);
}

async function lockTournament(c: PoolClient, tid: string) {
  const t = (await c.query("SELECT id, name, status, champion_id FROM tournaments WHERE id = $1 FOR UPDATE", [tid])).rows[0];
  if (!t) throw new HttpError(404, "Tournoi introuvable");
  return t as { id: string; name: string; status: string; champion_id: string | null };
}

adminRouter.get("/tournaments", wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.name, t.status, t.created_at, u.email AS owner_email, (SELECT count(*)::int FROM participants p WHERE p.tournament_id = t.id) AS participants
     FROM tournaments t JOIN users u ON u.id = t.owner_id ORDER BY t.created_at DESC LIMIT 200`
  );
  res.json({ tournaments: rows });
}));

adminRouter.post("/tournaments/:id/suspend", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const { reason: why } = reason.parse(req.body);
  await tx(async (c) => {
    const t = await lockTournament(c, id);
    if (t.status === "suspended") throw new HttpError(409, "Déjà suspendu");
    await c.query("UPDATE tournaments SET status = 'suspended' WHERE id = $1", [id]);
    await audit(c, req.user!.id, id, "suspend", { status: t.status }, { status: "suspended" }, why);
  });
  notify(id);
  res.json({ ok: true });
}));

adminRouter.post("/tournaments/:id/unsuspend", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const { reason: why } = reason.parse(req.body);
  await tx(async (c) => {
    const t = await lockTournament(c, id);
    if (t.status !== "suspended") throw new HttpError(409, "Ce tournoi n'est pas suspendu");
    const last = (await c.query("SELECT before_state FROM admin_audit_log WHERE tournament_id = $1 AND action = 'suspend' ORDER BY created_at DESC LIMIT 1", [id])).rows[0];
    const previous = (last?.before_state?.status as string | undefined) ?? "draft";
    await c.query("UPDATE tournaments SET status = $2 WHERE id = $1", [id, previous]);
    await audit(c, req.user!.id, id, "unsuspend", { status: "suspended" }, { status: previous }, why);
  });
  notify(id);
  res.json({ ok: true });
}));

adminRouter.post("/tournaments/:id/draw/reset", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const { reason: why } = reason.parse(req.body);
  await tx(async (c) => {
    const t = await lockTournament(c, id);
    const steps = (await c.query("SELECT step_no, kind, participant_a, participant_b FROM draw_steps WHERE tournament_id = $1 ORDER BY step_no", [id])).rows;
    await c.query("DELETE FROM matches WHERE tournament_id = $1", [id]);
    await c.query("DELETE FROM draw_spins WHERE tournament_id = $1", [id]);
    await c.query("DELETE FROM draw_steps WHERE tournament_id = $1", [id]);
    await c.query("UPDATE tournaments SET status = 'draft', champion_id = NULL, draw_validated_at = NULL WHERE id = $1", [id]);
    await audit(c, req.user!.id, id, "draw_reset", { status: t.status, champion_id: t.champion_id, steps }, { status: "draft" }, why);
  });
  notify(id);
  res.json({ ok: true });
}));

adminRouter.get("/audit", wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT a.id, a.action, a.reason, a.created_at, u.email AS admin_email, t.name AS tournament_name
     FROM admin_audit_log a JOIN users u ON u.id = a.admin_id LEFT JOIN tournaments t ON t.id = a.tournament_id ORDER BY a.created_at DESC LIMIT 200`
  );
  res.json({ entries: rows });
}));

adminRouter.get("/videos", wrap(async (_req, res) => {
  const { rows } = await pool.query("SELECT id, title, storage_key, active FROM videos ORDER BY created_at, title");
  res.json({ videos: rows });
}));

adminRouter.patch("/videos/:id", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const body = z.object({ title: z.string().trim().min(1).max(80).optional(), active: z.boolean().optional() }).parse(req.body);
  await tx(async (c) => {
    const v = (await c.query("SELECT id, title, active FROM videos WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!v) throw new HttpError(404, "Vidéo introuvable");
    if (body.active === false) {
      const others = (await c.query("SELECT count(*)::int AS n FROM videos WHERE active AND id <> $1", [id])).rows[0].n as number;
      if (others === 0) throw new HttpError(409, "Au moins une vidéo doit rester active");
    }
    await c.query("UPDATE videos SET title = coalesce($2, title), active = coalesce($3, active) WHERE id = $1", [id, body.title ?? null, body.active ?? null]);
    await audit(c, req.user!.id, null, "video_update", v, body, null);
  });
  res.json({ ok: true });
}));
