import { describe, expect, it } from "vitest";
import { runFullDraw } from "./draw";
import { buildBracket, champion, reportWinner, roundLabel } from "./bracket";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("arbre", () => {
  it("nombre de tours correct et noms des tours", () => {
    const expected: Record<number, number> = { 2: 1, 4: 2, 8: 3, 16: 4, 32: 5, 5: 3, 17: 5 };
    for (const [n, rounds] of Object.entries(expected))
      expect(buildBracket(runFullDraw(ids(Number(n)))).rounds.length).toBe(rounds);
    expect([1, 2, 3, 4, 5].map((r) => roundLabel(r, 5))).toEqual([
      "Seizièmes de finale", "Huitièmes de finale", "Quarts de finale", "Demi-finales", "Finale",
    ]);
  });

  it("joue un tournoi complet pour 2 à 64 joueurs avec n-1 matchs", () => {
    for (let n = 2; n <= 64; n++) {
      let br = buildBracket(runFullDraw(ids(n)));
      const r1 = br.rounds[0]!.flatMap((m) => [m.a, m.b]).filter(Boolean);
      expect(new Set(r1).size).toBe(n);
      let played = 0;
      for (const round of br.rounds)
        for (const m of round) {
          const cur = br.rounds[m.round - 1]![m.index]!;
          if (!cur.winner) {
            expect(cur.a && cur.b).toBeTruthy();
            br = reportWinner(br, cur.id, cur.a!);
            played++;
          }
        }
      expect(played).toBe(n - 1);
      expect(champion(br)).not.toBeNull();
    }
  });

  it("les exemptions avancent automatiquement et jamais deux dans le même match", () => {
    const br = buildBracket(runFullDraw(ids(5)));
    const byes = br.rounds[0]!.filter((m) => m.bye);
    expect(byes.length).toBe(3);
    for (const m of byes) expect(m.b).toBeNull(), expect(m.winner).toBe(m.a);
  });

  it("refuse les résultats invalides", () => {
    const br = buildBracket(runFullDraw(ids(4)));
    const m = br.rounds[0]![0]!;
    expect(() => reportWinner(br, m.id, "inconnu")).toThrow();
    expect(() => reportWinner(br, "r2m0", "p1")).toThrow();
    const after = reportWinner(br, m.id, m.a!);
    expect(() => reportWinner(after, m.id, m.b!)).toThrow();
    expect(br.rounds[0]![0]!.winner).toBeNull();
  });
});
