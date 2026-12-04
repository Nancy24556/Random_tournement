import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { HttpError, wrap } from "../http";
import { requireAuth, sha } from "../auth";
import { loadState } from "../state";

export const publicRouter = Router();

publicRouter.get("/:token", wrap(async (req, res) => {
  const token = z.string().min(20).max(100).safeParse(req.params.token);
  if (!token.success) throw new HttpError(404, "Lien invalide");
  const row = (await pool.query("SELECT id FROM tournaments WHERE share_token_hash = $1", [sha(token.data)])).rows[0];
  if (!row) throw new HttpError(404, "Lien invalide ou expiré");
  res.json({ ...(await loadState(row.id)), role: "SPECTATOR", canOrganize: false });
}));

export const invitationsRouter = Router();
invitationsRouter.use(requireAuth);

invitationsRouter.post("/accept", wrap(async (req, res) => {
  const body = z.object({ token: z.string().min(20).max(100) }).parse(req.body);
  const inv = (await pool.query("SELECT tournament_id, email, role FROM invitations WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()", [sha(body.token)])).rows[0];
  if (!inv) throw new HttpError(404, "Invitation invalide ou expirée");
  if (String(inv.email).toLowerCase() !== req.user!.email.toLowerCase()) throw new HttpError(403, "Cette invitation est destinée à une autre adresse email");
  await pool.query("INSERT INTO tournament_members (tournament_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [inv.tournament_id, req.user!.id, inv.role]);
  await pool.query("UPDATE invitations SET accepted_at = now() WHERE token_hash = $1", [sha(body.token)]);
  res.json({ tournamentId: inv.tournament_id });
}));
