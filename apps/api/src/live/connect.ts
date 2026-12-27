import { keySetUnavailable, verifyAccessToken } from "../auth/jwt";
import { askDirectly } from "./ask";
import type { Env } from "../env";
import { errorLogText } from "../observability/capture";
import { networkOf } from "../public-links/guard";
import type { FrameVersion } from "./frames";
import { LiveSocket } from "./socket";
import type { LiveWorld } from "./socket";

export const LIVE_PATH = "/realtime/v1/websocket";

/** Opens a device's live connection (socket.ts). */
export async function connectLive(
  request: Request,
  env: Env,
  { connectionString, rooms }: Way,
): Promise<Response> {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("This address takes a WebSocket.", { status: 426 });
  }
  const from = networkOf(request.headers.get("cf-connecting-ip") ?? "unknown");
  const permit = await env.LIVE_CONNECT_RATE_LIMITER?.limit({ key: from });
  if (permit?.success === false) return new Response("Try again shortly.", { status: 429 });
  const asked = new URL(request.url).searchParams.get("vsn") ?? "1.0.0";
  const version: FrameVersion = asked.startsWith("2.") ? 2 : 1;

  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  const socket = new LiveSocket(version, ours, worldOf(env, connectionString, rooms));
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

/** Where updates wait and who may hear them is asked, and where they go. */
export interface Way {
  connectionString: string;
  rooms: LiveRooms;
}

/** Null where live updates still go through SUPABASE_URL. */
export function wayOf(env: Env): Way | null {
  if (env.DB === undefined || env.LIVE_ROOMS === undefined) return null;
  return { connectionString: env.DB.connectionString, rooms: env.LIVE_ROOMS };
}

function worldOf(env: Env, connectionString: string, rooms: LiveRooms): LiveWorld {
  return {
    identify: async (token) => {
      try {
        return await verifyAccessToken(token, env);
      } catch (error) {
        if (keySetUnavailable(error)) throw error;
        return null;
      }
    },
    allowed: async ({ userId, sessionId, aal }, topics) =>
      JSON.parse(
        await askDirectly(
          connectionString,
          `select to_json(public.live_topics_allowed(
             $1::uuid, nullif($2, '')::uuid, $3,
             array(select jsonb_array_elements_text($4::jsonb))
           ))::text as body`,
          [userId, sessionId ?? "", aal, JSON.stringify(topics)],
        ),
      ) as string[],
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
