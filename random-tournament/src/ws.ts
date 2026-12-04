import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { pool } from "./db";
import { sha, userFromCookie, type AuthUser } from "./auth";
import { getAccess } from "./state";
import { canView } from "./permissions";

const subs = new Map<string, Set<WebSocket>>();
const joined = new WeakMap<WebSocket, Set<string>>();
const owners = new WeakMap<WebSocket, AuthUser | null>();

export function notify(tid: string) {
  for (const ws of subs.get(tid) ?? []) if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "update" }));
}

export function attachWs(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  server.on("upgrade", async (req, socket, head) => {
    try {
      if (!req.url?.startsWith("/ws")) return socket.destroy();
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return socket.destroy();
      const found = await userFromCookie(req.headers.cookie).catch(() => null);
      wss.handleUpgrade(req, socket, head, (ws) => {
        owners.set(ws, found?.user ?? null);
        wss.emit("connection", ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (ws: WebSocket) => {
    joined.set(ws, new Set());
    ws.on("message", async (raw) => {
      try {
        const m = JSON.parse(String(raw));
        let tid: string | null = null;
        if (typeof m.shareToken === "string") {
          tid = (await pool.query("SELECT id FROM tournaments WHERE share_token_hash = $1", [sha(m.shareToken)])).rows[0]?.id ?? null;
        } else if (typeof m.tournamentId === "string" && owners.get(ws)) {
          const access = await getAccess(owners.get(ws)!, m.tournamentId);
          if (access && canView(access)) tid = m.tournamentId;
        }
        if (!tid) return;
        if (!subs.has(tid)) subs.set(tid, new Set());
        subs.get(tid)!.add(ws);
        joined.get(ws)!.add(tid);
      } catch {}
    });
    ws.on("close", () => {
      for (const tid of joined.get(ws) ?? []) subs.get(tid)?.delete(ws);
    });
  });

  setInterval(() => {
    for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, 30_000).unref();
}
