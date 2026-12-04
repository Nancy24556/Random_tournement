import { pickOne, secureRng, type DrawStep, type Rng } from "./draw";

export type Spin = { participant: string; videoId: string };

export const drawOrder = (steps: readonly DrawStep[]): string[] =>
  steps.flatMap((s) => (s.kind === "duel" ? [s.a, s.b] : [s.player]));

export function assignUniqueVideos(order: readonly string[], availableVideoIds: readonly string[], rng: Rng = secureRng): Spin[] {
  if (availableVideoIds.length < order.length) throw new Error("Pas assez de vidéos disponibles");
  const pool = [...availableVideoIds];
  return order.map((participant) => {
    const videoId = pickOne(pool, rng);
    pool.splice(pool.indexOf(videoId), 1);
    return { participant, videoId };
  });
}

export function replayVideo(spins: readonly Spin[], winner: string): string {
  const spin = spins.find((s) => s.participant === winner);
  if (!spin) throw new Error("Ce joueur n'a pas de tirage enregistré");
  return spin.videoId;
}
