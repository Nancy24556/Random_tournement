import { describe, expect, it } from "vitest";
import { runFullDraw } from "./draw";
import { buildBracket, champion, reportWinner } from "./bracket";
import { assignUniqueVideos, drawOrder, replayVideo } from "./videos";

const ids = (n: number, p = "p") => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);

describe("vidéos", () => {
  it("une vidéo unique par joueur, uniquement parmi les vidéos disponibles", () => {
    const available = ids(15, "v");
    const spins = assignUniqueVideos(drawOrder(runFullDraw(ids(11))), available);
    expect(spins.length).toBe(11);
    for (const s of spins) expect(available).toContain(s.videoId);
    expect(new Set(spins.map((s) => s.videoId)).size).toBe(11);
  });

  it("refuse quand il y a moins de vidéos que de joueurs", () => {
    expect(() => assignUniqueVideos(ids(4), ids(3, "v"))).toThrow();
    expect(assignUniqueVideos(ids(3), ids(3, "v")).length).toBe(3);
  });

  it("la vidéo du premier tirage du vainqueur revient à la finale", () => {
    const steps = runFullDraw(ids(8));
    const spins = assignUniqueVideos(drawOrder(steps), ids(21, "v"));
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
    expect(() => assignUniqueVideos(["a"], [])).toThrow();
    expect(() => replayVideo([{ participant: "a", videoId: "v1" }], "z")).toThrow();
  });
});
