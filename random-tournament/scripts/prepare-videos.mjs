import { spawnSync } from "node:child_process";
import { readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { join, parse } from "node:path";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error("Usage : node scripts/prepare-videos.mjs <dossier_source> <dossier_sortie>");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const probe = (f) =>
  JSON.parse(
    spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", f], { encoding: "utf8" }).stdout
  );

const manifest = [];
for (const name of readdirSync(src).filter((n) => /\.(mp4|mov|m4v|webm)$/i.test(n))) {
  const info = probe(join(src, name));
  const v = info.streams.find((s) => s.codec_type === "video");
  const a = info.streams.find((s) => s.codec_type === "audio");
  if (!v) { console.warn("Ignoré (pas de vidéo) :", name); continue; }
  const compatible = v.codec_name === "h264" && (!a || a.codec_name === "aac");
  const file = parse(name).name + ".mp4";
  const codec = compatible
    ? ["-c", "copy"]
    : ["-vf", "scale='min(720,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k"];
  const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", join(src, name), ...codec, "-movflags", "+faststart", join(out, file)], { stdio: "inherit" });
  if (r.status !== 0) { console.error("Échec :", name); continue; }
  manifest.push({ file, title: parse(name).name, width: v.width, height: v.height, durationSeconds: Math.round(Number(info.format.duration)), transcoded: !compatible });
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`${manifest.length} vidéos prêtes, ${manifest.filter((m) => m.transcoded).length} converties en H.264.`);
