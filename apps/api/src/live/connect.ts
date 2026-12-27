import { keySetUnavailable, verifyAccessToken } from "../auth/jwt";
import { getDb } from "../db";
import type { Env } from "../env";
import { errorLogText } from "../observability/capture";
import type { FrameVersion } from "./frames";
import { LiveSocket } from "./socket";
import type { LiveWorld } from "./socket";

export const LIVE_PATH = "/realtime/v1/websocket";

/** Opens a device's live connection (socket.ts). */
export function connectLive(request: Request, env: Env, rooms: LiveRooms): Response {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("This address takes a WebSocket.", { status: 426 });
  }
  const asked = new URL(request.url).searchParams.get("vsn") ?? "1.0.0";
  const version: FrameVersion = asked.startsWith("2.") ? 2 : 1;

  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  const socket = new LiveSocket(version, ours, worldOf(env, rooms));
  ours.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") return;
    socket.receive(data).catch((error: unknown) => {
      console.error("live connection failed:", errorLogText(error));
      ours.close(1011, "try again");
      socket.over();
    });
  });
  ours.addEventListener("close", () => {
    socket.over();
    ours.close();
  });
  ours.addEventListener("error", () => {
    socket.over();
  });
  return new Response(null, { status: 101, webSocket: theirs });
}

export type LiveRooms = NonNullable<Env["LIVE_ROOMS"]>;

function worldOf(env: Env, rooms: LiveRooms): LiveWorld {
  return {
    identify: async (token) => {
      try {
        return await verifyAccessToken(token, env);
      } catch (error) {
        if (keySetUnavailable(error)) throw error;
        return null;
      }
    },
    allowed: async (userId, topics) => {
      const { data, error } = await getDb(env).rpc("live_topics_allowed", {
        p_user_id: userId,
        p_topics: topics,
      });
      if (error) throw new Error(`live topics check failed: ${error.message}`);
      return data as string[];
    },
    enter: async (companyId, hears) => {
      const room = rooms.get(rooms.idFromName(companyId));
      const { webSocket: line } = await room.fetch("https://live-room/", {
        headers: { Upgrade: "websocket" },
      });
      if (line === null) throw new Error("the live room gave no connection");
      line.addEventListener("message", ({ data }) => {
        if (typeof data === "string") hears.message(data);
      });
      line.addEventListener("close", () => {
        hears.closed();
      });
      line.addEventListener("error", () => {
        hears.closed();
      });
      line.accept();
      return line;
    },
  };
}
