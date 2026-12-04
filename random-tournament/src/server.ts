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

app.get("/media/:id", wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT storage_key FROM videos WHERE id = $1", [uid(req.params.id)]);
  const file = rows[0] && listMedia().get(rows[0].storage_key);
  if (!file) throw new HttpError(404, "Vidéo introuvable");
  res.sendFile(file, { acceptRanges: true, maxAge: "1d" });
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
