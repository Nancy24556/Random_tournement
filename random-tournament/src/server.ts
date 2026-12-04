import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createServer } from "node:http";
import { join } from "node:path";
import { listMedia, migrate, pool, root } from "./db";
import { attachUser, bootstrapAdmin } from "./auth";
import { errorHandler, originCheck, uid, wrap, HttpError } from "./http";
import { authRouter } from "./routes/auth";
import { tournamentsRouter } from "./routes/tournaments";
import { publicRouter, invitationsRouter } from "./routes/public";
import { adminRouter } from "./routes/admin";
import { attachWs } from "./ws";

export const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        mediaSrc: ["'self'"],
        connectSrc: ["'self'", "ws:", "wss:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  })
);
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});
app.use(express.json({ limit: "20kb" }));
app.use(originCheck);
app.use("/api", rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: "Trop de requêtes" } }));
app.use("/api", attachUser);
app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);
app.use("/api/invitations", invitationsRouter);
app.use("/api/tournaments", tournamentsRouter);
app.use("/api/admin", adminRouter);

const CHUNK = 8 * 1024 * 1024;

app.get("/media/:id", wrap(async (req, res) => {
  const id = uid(req.params.id);
  const meta = (
    await pool.query("SELECT storage_key, mime_type, (data IS NOT NULL) AS in_db, CASE WHEN data IS NULL THEN 0 ELSE octet_length(data) END AS db_size FROM videos WHERE id = $1", [id])
  ).rows[0];
  if (!meta) throw new HttpError(404, "Vidéo introuvable");
  if (!meta.in_db) {
    const file = listMedia().get(meta.storage_key);
    if (!file) throw new HttpError(404, "Vidéo introuvable");
    return void res.sendFile(file, { acceptRanges: true, maxAge: "1d" });
  }
  const size = Number(meta.db_size);
  let start = 0;
  let end = size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (m && (m[1] || m[2])) {
    if (m[1] === "") start = Math.max(0, size - Number(m[2]));
    else {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    }
    if (start > end || start >= size) return void res.status(416).set("Content-Range", `bytes */${size}`).end();
    end = Math.min(end, start + CHUNK - 1);
    status = 206;
  }
  const chunk = (
    await pool.query("SELECT substring(data FROM $2::int FOR $3::int) AS chunk FROM videos WHERE id = $1", [id, start + 1, end - start + 1])
  ).rows[0].chunk as Buffer;
  res.status(status).set({
    "Content-Type": meta.mime_type,
    "Accept-Ranges": "bytes",
    "Content-Length": String(chunk.length),
    "Cache-Control": "public, max-age=86400, immutable",
    ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  res.end(chunk);
}));

app.use(express.static(join(root, "public"), { maxAge: "5m" }));
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Introuvable" });
});
app.use(errorHandler);

if (process.env.NODE_ENV !== "test") {
  await migrate();
  await bootstrapAdmin();
  const server = createServer(app);
  attachWs(server);
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, "0.0.0.0", () => console.log(`Random Tournament sur le port ${port}`));
  setInterval(() => pool.query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {}), 3_600_000).unref();
}
