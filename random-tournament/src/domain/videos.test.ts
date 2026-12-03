import { describe, expect, it } from "vitest";
import { runFullDraw } from "./draw";
import { buildBracket, champion, reportWinner } from "./bracket";
import { assignVideos, drawOrder, replayVideo } from "./videos";

const ids = (n: number, p = "p") => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);

describe("vidéos", () => {
  it("une vidéo par tirage, uniquement parmi les vidéos actives", () => {
    const active = ids(3, "v");
    const spins = assignVideos(drawOrder(runFullDraw(ids(11))), active);
    expect(spins.length).toBe(11);
    for (const s of spins) expect(active).toContain(s.videoId);
  });

  it("la vidéo du premier tirage du vainqueur revient à la finale", () => {
    const steps = runFullDraw(ids(8));
    const spins = assignVideos(drawOrder(steps), ids(21, "v"));
    let br = buildBracket(steps);
    for (const round of br.rounds)
      for (const m of round) {
        const cur = br.rounds[m.round - 1]![m.index]!;
        if (!cur.winner) br = reportWinner(br, cur.id, cur.b!);
      }
    const winner = champion(br)!;
    expect(replayVideo(spins, winner)).toBe(spins.find((s) => s.participant === winner)!.videoId);
  });

  it("refuse sans vidéo active ou pour un joueur inconnu", () => {
    expect(() => assignVideos(["a"], [])).toThrow();
    expect(() => replayVideo([{ participant: "a", videoId: "v1" }], "z")).toThrow();
  });
});
