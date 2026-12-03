import { randomInt } from "node:crypto";

export type DrawStep =
  | { kind: "duel"; a: string; b: string }
  | { kind: "bye"; player: string };

export type Rng = (max: number) => number;
export const secureRng: Rng = (max) => randomInt(max);

export function pickOne<T>(items: readonly T[], rng: Rng = secureRng): T {
  if (items.length === 0) throw new Error("Aucun participant disponible");
  return items[rng(items.length)] as T;
}

export function bracketSize(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

export function planDraw(n: number) {
  if (!Number.isInteger(n) || n < 2) throw new Error("Il faut au moins 2 participants");
  const size = bracketSize(n);
  return { size, duels: n - size / 2, byes: size - n };
}

export function drawNext(remaining: readonly string[], duelsLeft: number, rng: Rng = secureRng) {
  const first = pickOne(remaining, rng);
  const rest = remaining.filter((p) => p !== first);
  if (duelsLeft > 0) {
    const second = pickOne(rest, rng);
    const step: DrawStep = { kind: "duel", a: first, b: second };
    return { step, remaining: rest.filter((p) => p !== second) };
  }
  const step: DrawStep = { kind: "bye", player: first };
  return { step, remaining: rest };
}

export function runFullDraw(players: readonly string[], rng: Rng = secureRng): DrawStep[] {
  if (new Set(players).size !== players.length) throw new Error("Participants en double");
  let duelsLeft = planDraw(players.length).duels;
  let remaining = [...players];
  const steps: DrawStep[] = [];
  while (remaining.length > 0) {
    const r = drawNext(remaining, duelsLeft, rng);
    steps.push(r.step);
    remaining = r.remaining;
    if (r.step.kind === "duel") duelsLeft--;
  }
  return steps;
}
