import { DurableObject } from "cloudflare:workers";

/**
 * One workspace's live updates: what a change says goes to every device that is
 * connected, and so does who has a conversation open.
 *
 * Each connection here is one of our own, opened by live/socket.ts for one
 * device after it checked who that is. That side decides which topics the
 * device may hear, so this only passes things on. It sleeps between messages.
 */

export interface LiveUpdate {
  topic: string;
  event: string;
  payload: unknown;
}

/** One person's entry on one topic, as the apps read it. */
export interface PresenceMeta {
  phx_ref: string;
  [key: string]: unknown;
}

export type PresenceState = Record<string, { metas: PresenceMeta[] }>;

/** What a device's connection asks of the room. */
export type RoomRequest =
  | { do: "who"; topic: string }
  | { do: "track"; topic: string; key: string; meta: Record<string, unknown> }
  | { do: "untrack"; topic: string };

interface Entry {
  key: string;
  meta: PresenceMeta;
}

/** What survives the room's sleep, kept with each connection. */
type Tracked = Record<string, Entry>;

const only = ({ key, meta }: Entry): PresenceState => ({ [key]: { metas: [meta] } });

export class LiveRoomDO extends DurableObject {
  async fetch(): Promise<Response> {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /** Called by the server once a change is saved. */
  async publish(updates: LiveUpdate[]): Promise<void> {
    for (const update of updates) this.tell(update);
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    const asked = JSON.parse(message) as RoomRequest;
    if (asked.do === "who") {
      const payload = this.present(asked.topic);
      socket.send(JSON.stringify({ topic: asked.topic, event: "presence_state", payload }));
      return;
    }
    const tracked = trackedBy(socket);
    const { [asked.topic]: before, ...others } = tracked;
    if (asked.do === "untrack") {
      socket.serializeAttachment(others);
      if (before !== undefined) this.moved(asked.topic, {}, only(before));
      return;
    }
    const entry: Entry = {
      key: asked.key,
      meta: { ...asked.meta, phx_ref: crypto.randomUUID().slice(0, 13) },
    };
    socket.serializeAttachment({ ...others, [asked.topic]: entry });
    this.moved(asked.topic, only(entry), before === undefined ? {} : only(before));
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    this.left(socket);
    socket.close();
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    this.left(socket);
  }

  private left(socket: WebSocket): void {
    const tracked = trackedBy(socket);
    socket.serializeAttachment({});
    for (const [topic, entry] of Object.entries(tracked)) this.moved(topic, {}, only(entry));
  }

  private present(topic: string): PresenceState {
    const state: PresenceState = {};
    for (const socket of this.ctx.getWebSockets()) {
      const entry = trackedBy(socket)[topic];
      if (entry === undefined) continue;
      state[entry.key] ??= { metas: [] };
      state[entry.key].metas.push(entry.meta);
    }
    return state;
  }

  private moved(topic: string, joins: PresenceState, leaves: PresenceState): void {
    this.tell({ topic, event: "presence_diff", payload: { joins, leaves } });
  }

  private tell(update: LiveUpdate): void {
    const text = JSON.stringify(update);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(text);
      } catch {
        // It is closing, and webSocketClose says who left.
      }
    }
  }
}

function trackedBy(socket: WebSocket): Tracked {
  return (socket.deserializeAttachment() as Tracked | null) ?? {};
}
