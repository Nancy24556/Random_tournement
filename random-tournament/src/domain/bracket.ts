import { bracketSize, type DrawStep } from "./draw";

export type Match = {
  id: string;
  round: number;
  index: number;
  a: string | null;
  b: string | null;
  bye: boolean;
  winner: string | null;
};
export type Bracket = { size: number; rounds: Match[][] };

function propagate(rounds: Match[][], m: Match) {
  const next = rounds[m.round]?.[m.index >> 1];
  if (!next) return;
  if (m.index % 2 === 0) next.a = m.winner;
  else next.b = m.winner;
}

export function buildBracket(steps: readonly DrawStep[]): Bracket {
  const duels = steps.filter((s): s is Extract<DrawStep, { kind: "duel" }> => s.kind === "duel");
  const byes = steps.filter((s): s is Extract<DrawStep, { kind: "bye" }> => s.kind === "bye");
  const size = bracketSize(2 * duels.length + byes.length);
  const half = size / 2;
  const rounds: Match[][] = [];
  for (let r = 1, count = half; count >= 1; r++, count /= 2) {
    rounds.push(
      Array.from({ length: count }, (_, i) => ({
        id: `r${r}m${i}`, round: r, index: i, a: null, b: null, bye: false, winner: null,
      }))
    );
  }
  let d = 0;
  let b = 0;
  rounds[0]!.forEach((m, i) => {
    const isBye = Math.floor(((i + 1) * byes.length) / half) > Math.floor((i * byes.length) / half);
    if (isBye) {
      const p = byes[b++]!.player;
      m.a = p; m.bye = true; m.winner = p;
      propagate(rounds, m);
    } else {
      const s = duels[d++]!;
      m.a = s.a; m.b = s.b;
    }
  });
  return { size, rounds };
}

export function reportWinner(bracket: Bracket, matchId: string, winner: string): Bracket {
  const next = structuredClone(bracket);
  const m = next.rounds.flat().find((x) => x.id === matchId);
  if (!m) throw new Error("Match introuvable");
  if (m.winner) throw new Error("Résultat déjà enregistré");
  if (!m.a || !m.b) throw new Error("Le match n'est pas encore prêt");
  if (winner !== m.a && winner !== m.b) throw new Error("Le gagnant doit être l'un des deux joueurs");
  m.winner = winner;
  propagate(next.rounds, m);
  return next;
}

export const champion = (br: Bracket) => br.rounds.at(-1)![0]!.winner;

export function roundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  return ["Finale", "Demi-finales", "Quarts de finale", "Huitièmes de finale", "Seizièmes de finale"][fromEnd]
    ?? `1/${2 ** fromEnd} de finale`;
}
