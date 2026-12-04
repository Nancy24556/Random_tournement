import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new HttpError(404, "Introuvable");
  return v;
}

export function originCheck(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) return res.status(403).json({ error: "Origine refusée" });
    } catch {
      return res.status(403).json({ error: "Origine refusée" });
    }
  }
  next();
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? "Requête invalide" });
  const code = (err as { code?: string })?.code;
  if (code === "22P02") return res.status(404).json({ error: "Introuvable" });
  if ((err as { type?: string })?.type === "entity.too.large") return res.status(413).json({ error: "Fichier trop volumineux (50 Mo maximum)" });
  if ((err as { type?: string })?.type === "entity.parse.failed") return res.status(400).json({ error: "JSON invalide" });
  console.error(err);
  res.status(500).json({ error: "Erreur interne" });
}
