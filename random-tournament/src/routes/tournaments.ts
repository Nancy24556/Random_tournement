import { Router } from "express";
import type { Request } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool, tx } from "../db";
import { HttpError, uid, wrap } from "../http";
import { newToken, requireAuth, sha, type AuthUser } from "../auth";
import { canView, isOrganizer, roleLabel } from "../permissions";
import { drawNext, planDraw, type DrawStep } from "../domain/draw";
import { assignUniqueVideos } from "../domain/videos";
import { buildBracket, champion, reportWinner, type Bracket } from "../domain/bracket";
import { getAccess, loadState, toBracket } from "../state";
import { notify } from "../ws";

const name = z.string().trim().min(1, "Nom requis").max(60, "Nom trop long (60 max)");
const MAX_PARTICIPANTS = 64;

export const tournamentsRouter = Router();
tournamentsRouter.use(requireAuth);

const baseUrl = (req: Request) => process.env.PUBLIC_URL ?? `${req.protocol}://${req.get("host")}`;

async function lockOrganizer(c: PoolClient, tid: string, user: AuthUser) {
  const { rows } = await c.query(
    "SELECT t.id, t.owner_id, t.status, (SELECT m.role FROM tournament_members m WHERE m.tournament_id = t.id AND m.user_id = $2) AS member FROM tournaments t WHERE t.id = $1 FOR UPDATE OF t",
    [tid, user.id]
  );
  const t = rows[0];
  if (!t) throw new HttpError(404, "Tournoi introuvable");
  const access = { userRole: user.role, userId: user.id, ownerId: t.owner_id as string, member: t.member };
  if (!canView(access)) throw new HttpError(404, "Tournoi introuvable");
  if (!isOrganizer(access)) throw new HttpError(403, "Réservé à l'organisateur");
  if (t.status === "suspended") throw new HttpError(409, "Ce tournoi est suspendu");
  return t as { id: string; status: string };
}

async function saveBracket(c: PoolClient, tid: string, br: Bracket) {
  for (const m of br.rounds.flat()) {
    await c.query("UPDATE matches SET participant_a = $4, participant_b = $5, winner_id = $6 WHERE tournament_id = $1 AND round = $2 AND idx = $3", [tid, m.round, m.index, m.a, m.b, m.winner]);
  }
}

tournamentsRouter.get("/", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.name, t.status, t.created_at, CASE WHEN t.owner_id = $1 THEN 'ORGANIZER' ELSE m.role END AS role
     FROM tournaments t LEFT JOIN tournament_members m ON m.tournament_id = t.id AND m.user_id = $1
     WHERE t.owner_id = $1 OR m.user_id = $1 ORDER BY t.created_at DESC LIMIT 100`,
    [req.user!.id]
  );
  res.json({ tournaments: rows });
}));

tournamentsRouter.post("/", wrap(async (req, res) => {
  const body = z.object({ name, participants: z.array(name).max(MAX_PARTICIPANTS).default([]) }).parse(req.body);
  const seen = new Set<string>();
  const names = body.participants.filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
  const id = await tx(async (c) => {
    const t = (await c.query("INSERT INTO tournaments (owner_id, name) VALUES ($1, $2) RETURNING id", [req.user!.id, body.name])).rows[0];
    await c.query("INSERT INTO tournament_members (tournament_id, user_id, role) VALUES ($1, $2, 'ORGANIZER')", [t.id, req.user!.id]);
    for (const [i, n] of names.entries()) await c.query("INSERT INTO participants (tournament_id, name, position) VALUES ($1, $2, $3)", [t.id, n, i + 1]);
    return t.id as string;
  });
  res.status(201).json({ id });
}));

tournamentsRouter.get("/:id", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const access = await getAccess(req.user!, id);
  if (!access || !canView(access)) throw new HttpError(404, "Tournoi introuvable");
  res.json({ ...(await loadState(id)), role: roleLabel(access), canOrganize: isOrganizer(access) });
}));

tournamentsRouter.post("/:id/participants", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const body = z.object({ name }).parse(req.body);
  await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "draft") throw new HttpError(409, "Les participants ne sont plus modifiables");
    const { n, next } = (await c.query("SELECT count(*)::int AS n, coalesce(max(position), 0) + 1 AS next FROM participants WHERE tournament_id = $1", [id])).rows[0];
    if (n >= MAX_PARTICIPANTS) throw new HttpError(409, `${MAX_PARTICIPANTS} participants maximum`);
    try {
      await c.query("INSERT INTO participants (tournament_id, name, position) VALUES ($1, $2, $3)", [id, body.name, next]);
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpError(409, "Ce participant existe déjà");
      throw e;
    }
  });
  notify(id);
  res.status(201).json({ ok: true });
}));

tournamentsRouter.delete("/:id/participants/:pid", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const pid = uid(req.params.pid);
  await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "draft") throw new HttpError(409, "Les participants ne sont plus modifiables");
    await c.query("DELETE FROM participants WHERE id = $1 AND tournament_id = $2", [pid, id]);
  });
  notify(id);
  res.json({ ok: true });
}));

tournamentsRouter.post("/:id/draw/start", wrap(async (req, res) => {
  const id = uid(req.params.id);
  await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "draft") throw new HttpError(409, "Le tirage a déjà commencé");
    const n = (await c.query("SELECT count(*)::int AS n FROM participants WHERE tournament_id = $1", [id])).rows[0].n as number;
    if (n < 2) throw new HttpError(400, "Il faut au moins 2 participants");
    const videos = (await c.query("SELECT count(*)::int AS n FROM videos WHERE active")).rows[0].n as number;
    if (videos < n) throw new HttpError(409, `Il faut au moins ${n} vidéos actives pour ${n} joueurs (${videos} disponible${videos > 1 ? "s" : ""}) : demande au Super Admin d'en ajouter`);
    await c.query("UPDATE tournaments SET status = 'drawing' WHERE id = $1", [id]);
  });
  notify(id);
  res.json({ ok: true });
}));

tournamentsRouter.post("/:id/draw/next", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const out = await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "drawing") throw new HttpError(409, "Le tirage n'est pas en cours");
    const ids = (await c.query("SELECT id FROM participants WHERE tournament_id = $1 ORDER BY position", [id])).rows.map((r) => r.id as string);
    const steps = (await c.query("SELECT kind, participant_a, participant_b FROM draw_steps WHERE tournament_id = $1", [id])).rows;
    const drawn = new Set<string>(steps.flatMap((s) => [s.participant_a, s.participant_b].filter(Boolean) as string[]));
    const remaining = ids.filter((p) => !drawn.has(p));
    if (remaining.length === 0) throw new HttpError(409, "Tous les participants sont déjà tirés");
    const duelsLeft = planDraw(ids.length).duels - steps.filter((s) => s.kind === "duel").length;
    const r = drawNext(remaining, duelsLeft);
    const picked = r.step.kind === "duel" ? [r.step.a, r.step.b] : [r.step.player];
    await c.query("INSERT INTO draw_steps (tournament_id, step_no, kind, participant_a, participant_b) VALUES ($1, $2, $3, $4, $5)", [
      id, steps.length + 1, r.step.kind, picked[0], picked[1] ?? null,
    ]);
    const active = (await c.query("SELECT id FROM videos WHERE active AND id NOT IN (SELECT video_id FROM draw_spins WHERE tournament_id = $1 AND video_id IS NOT NULL)", [id])).rows.map((v) => v.id as string);
    const spinBase = (await c.query("SELECT count(*)::int AS n FROM draw_spins WHERE tournament_id = $1", [id])).rows[0].n as number;
    if (active.length < picked.length) throw new HttpError(409, "Plus assez de vidéos disponibles pour continuer le tirage");
    const spins = assignUniqueVideos(picked, active);
    for (const [i, s] of spins.entries()) {
      await c.query("INSERT INTO draw_spins (tournament_id, participant_id, spin_no, video_id) VALUES ($1, $2, $3, $4)", [id, s.participant, spinBase + i + 1, s.videoId]);
    }
    const done = r.remaining.length === 0;
    if (done) await c.query("UPDATE tournaments SET status = 'draw_pending_validation' WHERE id = $1", [id]);
    return { drawn: spins.map((s) => ({ participantId: s.participant, videoId: s.videoId })), status: done ? "draw_pending_validation" : "drawing" };
  });
  notify(id);
  res.json(out);
}));

tournamentsRouter.post("/:id/draw/validate", wrap(async (req, res) => {
  const id = uid(req.params.id);
  await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "draw_pending_validation") throw new HttpError(409, "Le tirage n'est pas prêt à être validé");
    const rows = (await c.query("SELECT kind, participant_a, participant_b FROM draw_steps WHERE tournament_id = $1 ORDER BY step_no", [id])).rows;
    const steps: DrawStep[] = rows.map((s) => (s.kind === "duel" ? { kind: "duel", a: s.participant_a, b: s.participant_b } : { kind: "bye", player: s.participant_a }));
    const br = buildBracket(steps);
    for (const m of br.rounds.flat()) {
      await c.query("INSERT INTO matches (tournament_id, round, idx, participant_a, participant_b, is_bye, winner_id) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
        id, m.round, m.index, m.a, m.b, m.bye, m.winner,
      ]);
    }
    await c.query("UPDATE tournaments SET status = 'in_progress', draw_validated_at = now() WHERE id = $1", [id]);
  });
  notify(id);
  res.json({ ok: true });
}));

tournamentsRouter.post("/:id/matches/:round/:idx/winner", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const round = z.coerce.number().int().min(1).max(10).parse(req.params.round);
  const idx = z.coerce.number().int().min(0).max(63).parse(req.params.idx);
  const body = z.object({ winnerId: z.string().uuid() }).parse(req.body);
  const out = await tx(async (c) => {
    const t = await lockOrganizer(c, id, req.user!);
    if (t.status !== "in_progress") throw new HttpError(409, "Le tournoi n'est pas en cours");
    const rows = (await c.query("SELECT round, idx, participant_a, participant_b, is_bye, winner_id FROM matches WHERE tournament_id = $1 ORDER BY round, idx", [id])).rows;
    let next: Bracket;
    try {
      next = reportWinner(toBracket(rows), `r${round}m${idx}`, body.winnerId);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    await saveBracket(c, id, next);
    const champ = champion(next);
    if (champ) await c.query("UPDATE tournaments SET status = 'finished', champion_id = $2 WHERE id = $1", [id, champ]);
    return { championId: champ };
  });
  notify(id);
  res.json(out);
}));

tournamentsRouter.post("/:id/share", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const token = newToken();
  await tx(async (c) => {
    await lockOrganizer(c, id, req.user!);
    await c.query("UPDATE tournaments SET share_token_hash = $2 WHERE id = $1", [id, sha(token)]);
  });
  res.json({ link: `${baseUrl(req)}/#/s/${token}` });
}));

tournamentsRouter.post("/:id/invitations", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const body = z.object({ email: z.string().trim().toLowerCase().email("Email invalide").max(254), role: z.enum(["PARTICIPANT", "SPECTATOR"]) }).parse(req.body);
  const token = newToken();
  await tx(async (c) => {
    await lockOrganizer(c, id, req.user!);
    await c.query("INSERT INTO invitations (token_hash, tournament_id, email, role, expires_at) VALUES ($1, $2, $3, $4, now() + interval '7 days')", [sha(token), id, body.email, body.role]);
  });
  res.status(201).json({ link: `${baseUrl(req)}/#/invite/${token}` });
}));
