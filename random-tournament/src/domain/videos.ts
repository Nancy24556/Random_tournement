import { pickOne, secureRng, type DrawStep, type Rng } from "./draw";

export type Spin = { participant: string; videoId: string };

export const drawOrder = (steps: readonly DrawStep[]): string[] =>
  steps.flatMap((s) => (s.kind === "duel" ? [s.a, s.b] : [s.player]));

export function assignVideos(order: readonly string[], activeVideoIds: readonly string[], rng: Rng = secureRng): Spin[] {
  if (activeVideoIds.length === 0) throw new Error("Aucune vidéo active disponible");
  return order.map((participant) => ({ participant, videoId: pickOne(activeVideoIds, rng) }));
}

export function replayVideo(spins: readonly Spin[], winner: string): string {
  const spin = spins.find((s) => s.participant === winner);
  if (!spin) throw new Error("Ce joueur n'a pas de tirage enregistré");
  return spin.videoId;
}
