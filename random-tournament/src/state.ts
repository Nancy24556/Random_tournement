import { pool } from "./db";
import type { AuthUser } from "./auth";
import type { Access } from "./permissions";
import type { Bracket, Match } from "./domain/bracket";
import { replayVideo } from "./domain/videos";

export async function getAccess(user: AuthUser, tid: string): Promise<Access | null> {
  const { rows } = await pool.query(
    "SELECT t.owner_id, m.role AS member FROM tournaments t LEFT JOIN tournament_members m ON m.tournament_id = t.id AND m.user_id = $2 WHERE t.id = $1",
    [tid, user.id]
  );
  const r = rows[0];
  return r ? { userRole: user.role, userId: user.id, ownerId: r.owner_id, member: r.member } : null;
}

type MatchRow = { round: number; idx: number; participant_a: string | null; participant_b: string | null; is_bye: boolean; winner_id: string | null };

export function toBracket(rows: MatchRow[]): Bracket {
  const rounds: Match[][] = [];
  for (const r of rows) {
    (rounds[r.round - 1] ??= []).push({
      id: `r${r.round}m${r.idx}`,
      round: r.round,
      index: r.idx,
      a: r.participant_a,
      b: r.participant_b,
      bye: r.is_bye,
      winner: r.winner_id,
    });
  }
  return { size: (rounds[0]?.length ?? 0) * 2, rounds };
}

export async function loadState(tid: string) {
  const t = (await pool.query("SELECT id, name, status, champion_id FROM tournaments WHERE id = $1", [tid])).rows[0];
  if (!t) return null;
  const [parts, steps, spins, matches, vids] = await Promise.all([
    pool.query("SELECT id, name FROM participants WHERE tournament_id = $1 ORDER BY position", [tid]),
    pool.query("SELECT step_no, kind, participant_a, participant_b, source FROM draw_steps WHERE tournament_id = $1 ORDER BY step_no", [tid]),
    pool.query("SELECT participant_id, spin_no, video_id FROM draw_spins WHERE tournament_id = $1 ORDER BY spin_no", [tid]),
    pool.query("SELECT round, idx, participant_a, participant_b, is_bye, winner_id FROM matches WHERE tournament_id = $1 ORDER BY round, idx", [tid]),
    pool.query("SELECT count(*)::int AS n FROM videos WHERE active"),
  ]);
  const spinList = spins.rows.map((s) => ({ participant: s.participant_id as string, videoId: s.video_id as string }));
  let championVideoId: string | null = null;
  if (t.champion_id) {
    try {
      championVideoId = replayVideo(spinList, t.champion_id);
    } catch {}
  }
  return {
    id: t.id as string,
    name: t.name as string,
    status: t.status as string,
    championId: (t.champion_id as string | null) ?? null,
    championVideoId,
    videosActive: vids.rows[0].n as number,
    participants: parts.rows as { id: string; name: string }[],
    steps: steps.rows.map((s) => ({ no: s.step_no as number, kind: s.kind as string, a: s.participant_a as string, b: (s.participant_b as string | null) ?? null, source: s.source as string })),
    spins: spinList.map((s) => ({ participantId: s.participant, videoId: s.videoId })),
    rounds: toBracket(matches.rows).rounds,
  };
}
