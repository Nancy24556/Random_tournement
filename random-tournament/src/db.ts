import pg from "pg";
import type { PoolClient } from "pg";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL manquant");

export const pool = new pg.Pool({
  connectionString: url,
  ssl: /\.render\.com/.test(url) || process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

export const root = fileURLToPath(new URL("..", import.meta.url));

let mediaCache: Map<string, string> | null = null;
export function listMedia(): Map<string, string> {
  if (mediaCache) return mediaCache;
  const dirs = (process.env.MEDIA_DIRS ? process.env.MEDIA_DIRS.split(",") : [join(root, "media"), resolve(root, "..")]).filter(existsSync);
  const out = new Map<string, string>();
  for (const dir of dirs) {
    for (const name of readdirSync(dir)) {
      if (/^[\w.-]+\.mp4$/i.test(name) && !out.has(name)) out.set(name, join(dir, name));
    }
  }
  return (mediaCache = out);
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function migrate() {
  const { rows } = await pool.query("SELECT to_regclass('public.users') AS t");
  if (!rows[0].t) await pool.query(readFileSync(join(root, "db/schema.sql"), "utf8"));
  await pool.query("ALTER TABLE videos ADD COLUMN IF NOT EXISTS data BYTEA");
  await pool.query("ALTER TABLE videos ADD COLUMN IF NOT EXISTS size_bytes BIGINT");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS draw_spins_unique_video ON draw_spins (tournament_id, video_id) WHERE video_id IS NOT NULL").catch((e) => console.warn("Index d'unicité des vidéos non créé :", e.message));
  const known = new Set((await pool.query("SELECT storage_key FROM videos")).rows.map((r) => r.storage_key as string));
  let n = known.size;
  for (const name of [...listMedia().keys()].sort()) {
    const size = statSync(listMedia().get(name)!).size;
    if (known.has(name)) {
      await pool.query("UPDATE videos SET size_bytes = $2 WHERE storage_key = $1", [name, size]);
      continue;
    }
    n++;
    await pool.query("INSERT INTO videos (title, storage_key, size_bytes) VALUES ($1, $2, $3)", [`Vidéo ${n}`, name, size]);
  }
}
