import { durableObjectLock, type DurableObjectNamespaceLike } from "@phonicfactory/atproto-cf-auth/server";
import type { Live } from "../ports/live.js";

/** Workers' own globals, which the Node types don't know. */
declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };

interface RoomState {
  acceptWebSocket(socket: WebSocket): void;
  getWebSockets(): WebSocket[];
}

/** Longer than anything done in turn takes: whoever stopped halfway holds the rest up for this long. */
const TURN_MS = 60 * 1000;

/**
 * The Durable Object behind `LIVE` in wrangler.jsonc: one per campaign, and
 * per character being made, holding its watchers' sockets open. It only ever says "changed", so
 * nothing private passes through it. The sockets hibernate, so watching costs
 * nothing while nothing happens.
 */
export class LiveRoom {
  constructor(private readonly state: RoomState) {}

  fetch(request: Request): Response {
    if (request.headers.get("upgrade") === "websocket") {
      const { 0: theirs, 1: ours } = new WebSocketPair();
      this.state.acceptWebSocket(ours);
      return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
    }
    for (const socket of this.state.getWebSockets()) {
      try {
        socket.send("changed");
      } catch {
        // They've just gone.
      }
    }
    return new Response(null, { status: 204 });
  }

  /** Watchers have nothing to say. */
  webSocketMessage(): void {}
}

/** Which campaign or creation this request asks to watch, if it's asking for a socket. Its route (routes/campaigns.ts, routes/creations.ts) says whether they may. */
export function watching(request: Request): string | null {
  if (request.headers.get("upgrade") !== "websocket") return null;
  const id = /^\/api\/(?:campaigns|creations)\/([^/]+)\/live$/.exec(new URL(request.url).pathname)?.[1];
  return id ? decodeURIComponent(id) : null;
}

/** Turns are taken with the lock sign-in uses, under names no DID can have. */
export function durableObjectLive({ rooms, locks }: { rooms: DurableObjectNamespaceLike; locks: DurableObjectNamespaceLike }): Live {
  const lock = durableObjectLock(locks, { leaseMs: TURN_MS });
  return {
    inTurn: async (id, work) => lock(`live:${id}`, work),
    async changed(id) {
      await rooms.get(rooms.idFromName(id) as never).fetch("https://live.room/changed", { method: "POST" });
    },
  };
}
