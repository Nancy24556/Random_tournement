import { describe, expect, it } from "vitest";
import { pickOne, planDraw, runFullDraw } from "./draw";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("tirage", () => {
  it("refuse moins de 2 joueurs et les doublons", () => {
    expect(() => planDraw(1)).toThrow();
    expect(() => runFullDraw(["a", "a"])).toThrow();
  });

  it("place chaque joueur exactement une fois, de 2 à 70 joueurs", () => {
    for (let n = 2; n <= 70; n++) {
      const steps = runFullDraw(ids(n));
      const seen = steps.flatMap((s) => (s.kind === "duel" ? [s.a, s.b] : [s.player]));
      expect(seen.length).toBe(n);
      expect(new Set(seen).size).toBe(n);
      const plan = planDraw(n);
      expect(steps.filter((s) => s.kind === "duel").length).toBe(plan.duels);
      expect(steps.filter((s) => s.kind === "bye").length).toBe(plan.byes);
    }
  });

  it("un joueur n'affronte jamais lui-même", () => {
    for (let k = 0; k < 200; k++)
      for (const s of runFullDraw(ids(9))) if (s.kind === "duel") expect(s.a).not.toBe(s.b);
  });

  it("le générateur sécurisé est uniforme", () => {
    const items = ids(6);
    const counts = new Map<string, number>();
    for (let k = 0; k < 6000; k++) {
      const p = pickOne(items);
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    for (const c of counts.values()) expect(c).toBeGreaterThan(800), expect(c).toBeLessThan(1200);
  });
});
