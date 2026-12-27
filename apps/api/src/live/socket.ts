import { errorLogText } from "../observability/capture";
import type { LiveUpdate, RoomRequest } from "./room";
import { readFrame, writeFrame } from "./frames";
import type { Frame, FrameVersion } from "./frames";

/**
 * One device's live connection.
 *
 * It stays in the Worker, which answers the device's heartbeats itself, checks
 * every topic it asks for, and passes on what its workspace's room (room.ts)
 * says about those topics and nothing else. A topic is only heard while the
 * token it was asked for with is good, and is checked again when the device
 * brings a new one and whenever somebody's access changes.
 */

/** A no the device is told the reason for. */
class RefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusedError";
  }
}

/** Our end of a connection. */
export interface Line {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

export interface Listener {
  userId: string;
  /** When the token ends, in seconds. */
  expiresAt: number;
}

export interface LiveWorld {
  /** Who a token belongs to, or null for a token that isn't good. */
  identify(token: string): Promise<Listener | null>;
  /** Which of these topics somebody may listen to. */
  allowed(userId: string, topics: string[]): Promise<string[]>;
  /** A connection to a workspace's room. */
  enter(companyId: string, hears: { message(text: string): void; closed(): void }): Promise<Line>;
}

const PREFIX = "realtime:";
const COMPANY_TOPIC = /^company:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?::|$)/iu;
const PRESENCE = ":presence";

const LONGEST_MESSAGE = 32_768;
const LARGEST_PRESENCE = 1024;
const MOST_TOPICS = 500;
const MOST_WAITING = 1000;
/** A connection that hasn't joined anything by now isn't one of the apps. */
const TIME_TO_JOIN_MS = 60_000;

interface Channel {
  joinRef: string | null;
  topic: string;
  companyId: string;
  listener: Listener;
  token: string;
  /** The name this device goes by here, or null when it isn't told who is here. */
  presenceKey: string | null;
}

export class LiveSocket {
  private readonly version: FrameVersion;
  private readonly device: Line;
  private readonly world: LiveWorld;
  private readonly openedAt = Date.now();

  /** By the topic as the device writes it. */
  private readonly channels = new Map<string, Channel>();
  private readonly rooms = new Map<string, Promise<Line>>();
  private waiting: Frame[] = [];
  private isWorking = false;
  private isOver = false;

  constructor(version: FrameVersion, device: Line, world: LiveWorld) {
    this.version = version;
    this.device = device;
    this.world = world;
  }

  /** A message from the device. Settles once everything waiting is answered. */
  async receive(message: string): Promise<void> {
    if (message.length > LONGEST_MESSAGE) {
      this.end(1009, "too long");
      return;
    }
    const frame = readFrame(this.version, message);
    if (frame === null) return;
    if (frame.topic === "phoenix") {
      this.heartbeat(frame);
      return;
    }
    if (this.waiting.length >= MOST_WAITING) {
      this.end(1008, "too much at once");
      return;
    }
    this.waiting.push(frame);
    await this.work();
  }

  /** The device is gone. */
  over(): void {
    this.isOver = true;
    this.channels.clear();
    for (const room of this.rooms.values()) {
      room.then((line) => line.close()).catch(() => undefined);
    }
    this.rooms.clear();
  }

  private end(code: number, reason: string): void {
    this.device.close(code, reason);
    this.over();
  }

  private heartbeat(frame: Frame): void {
    this.closeEnded();
    if (this.channels.size === 0 && Date.now() - this.openedAt > TIME_TO_JOIN_MS) {
      this.end(1008, "nothing joined");
      return;
    }
    this.reply(frame, "ok");
  }

  /** Answers in the order asked. What arrived together is checked together. */
  private async work(): Promise<void> {
    if (this.isWorking) return;
    this.isWorking = true;
    try {
      while (this.waiting.length > 0 && !this.isOver) {
        const batch = this.waiting;
        this.waiting = [];
        // oxlint-disable-next-line no-await-in-loop -- in the order asked
        await this.answer(batch);
      }
    } finally {
      this.isWorking = false;
    }
  }

  private async answer(batch: Frame[]): Promise<void> {
    const check = this.checker(
      batch.filter(({ event }) => event === "phx_join" || event === "access_token"),
    );
    for (const frame of batch) {
      if (this.isOver) return;
      switch (frame.event) {
        case "phx_join": {
          // oxlint-disable-next-line no-await-in-loop -- in the order asked
          await this.join(frame, check);
          break;
        }
        case "phx_leave": {
          this.leave(frame);
          break;
        }
        case "access_token": {
          // oxlint-disable-next-line no-await-in-loop -- in the order asked
          await this.renew(frame, check);
          break;
        }
        case "presence": {
          this.announce(frame);
          break;
        }
        default:
        // Devices only listen. The server is the one that says things.
      }
    }
  }

  /**
   * Says who a frame's token belongs to, and that they may hear its topic. One
   * question to the database covers everything one person asked for together.
   */
  private checker(frames: Frame[]): (frame: Frame) => Promise<Listener> {
    const listeners = new Map<string, Promise<Listener | null>>();
    const asked = new Map<string, Promise<Set<string>>>();

    const identify = (token: string) => {
      const known = listeners.get(token) ?? this.world.identify(token);
      listeners.set(token, known);
      return known;
    };
    const topicsOf = async (token: string, userId: string) => {
      const topics = frames
        .filter((frame) => tokenOf(frame) === token)
        .map(({ topic }) => topic.slice(PREFIX.length));
      return new Set(await this.world.allowed(userId, [...new Set(topics)]));
    };

    return async (frame) => {
      const token = tokenOf(frame);
      const listener = await identify(token);
      if (listener === null || hasEnded(listener)) {
        throw new RefusedError("InvalidJWTToken: Token has expired");
      }
      const topics = asked.get(token) ?? topicsOf(token, listener.userId);
      asked.set(token, topics);
      if (!(await topics).has(frame.topic.slice(PREFIX.length))) {
        throw new RefusedError(
          "Unauthorized: You do not have permissions to read from this Channel topic",
        );
      }
      return listener;
    };
  }

  private async join(frame: Frame, check: (frame: Frame) => Promise<Listener>): Promise<void> {
    const topic = frame.topic.slice(PREFIX.length);
    const companyId = COMPANY_TOPIC.exec(topic)?.[1].toLowerCase();
    try {
      if (!frame.topic.startsWith(PREFIX) || companyId === undefined) {
        throw new RefusedError("Unauthorized: no such topic");
      }
      if (this.channels.size >= MOST_TOPICS && !this.channels.has(frame.topic)) {
        throw new RefusedError("ChannelRateLimitReached: too many topics");
      }
      const listener = await check(frame);
      const room = await this.room(companyId);
      const presenceKey = topic.endsWith(PRESENCE) ? presenceKeyOf(frame, listener) : null;
      const before = this.channels.get(frame.topic);
      if (before?.presenceKey) ask(room, { do: "untrack", topic });
      this.channels.set(frame.topic, {
        joinRef: frame.joinRef ?? frame.ref,
        topic,
        companyId,
        listener,
        token: tokenOf(frame),
        presenceKey,
      });
      this.reply(frame, "ok", { postgres_changes: [] });
      if (presenceKey !== null) ask(room, { do: "who", topic });
    } catch (error) {
      if (!(error instanceof RefusedError)) console.error("live join failed:", errorLogText(error));
      this.reply(frame, "error", {
        reason: error instanceof RefusedError ? error.message : "UnableToConnect: try again",
      });
    }
  }

  private leave(frame: Frame): void {
    const channel = this.channels.get(frame.topic);
    this.reply(frame, "ok");
    if (channel !== undefined) this.closeChannel(frame.topic, channel, "phx_close");
  }

  private async renew(frame: Frame, check: (frame: Frame) => Promise<Listener>): Promise<void> {
    const channel = this.channels.get(frame.topic);
    if (channel === undefined || tokenOf(frame) === channel.token) return;
    try {
      const listener = await check(frame);
      if (listener.userId !== channel.listener.userId) {
        throw new RefusedError("Unauthorized: another person's token");
      }
      channel.listener = listener;
      channel.token = tokenOf(frame);
    } catch (error) {
      if (error instanceof RefusedError) {
        this.closeChannel(frame.topic, channel, "phx_close", error);
      } else console.error("live token check failed:", errorLogText(error));
    }
  }

  private announce(frame: Frame): void {
    const channel = this.channels.get(frame.topic);
    if (!channel?.presenceKey || hasEnded(channel.listener)) return;
    const { topic, presenceKey: key } = channel;
    const room = this.rooms.get(channel.companyId);
    if (frame.payload.event === "untrack") {
      LiveSocket.later(room, { do: "untrack", topic });
    } else if (frame.payload.event === "track") {
      const { payload } = frame.payload;
      if (JSON.stringify(payload ?? {}).length > LARGEST_PRESENCE) return;
      const meta = { ...(payload as Record<string, unknown>) };
      // Nobody can say they are somebody else.
      if ("user_id" in meta) meta.user_id = channel.listener.userId;
      LiveSocket.later(room, { do: "track", topic, key, meta });
    }
    this.reply(frame, "ok");
  }

  private async room(companyId: string): Promise<Line> {
    const known = this.rooms.get(companyId);
    if (known !== undefined) return known;
    const entering = this.world.enter(companyId, {
      message: (text) => {
        this.hear(companyId, text);
      },
      closed: () => {
        this.lost(companyId);
      },
    });
    this.rooms.set(companyId, entering);
    try {
      return await entering;
    } catch (error) {
      this.rooms.delete(companyId);
      throw error;
    }
  }

  /** Without its room a topic is silent, and the device has to know to ask again. */
  private lost(companyId: string): void {
    this.rooms.delete(companyId);
    for (const [name, channel] of this.channels) {
      if (channel.companyId === companyId) this.closeChannel(name, channel, "phx_error");
    }
  }

  private hear(companyId: string, text: string): void {
    const { topic, event, payload } = JSON.parse(text) as LiveUpdate;
    const name = `${PREFIX}${topic}`;
    const channel = this.channels.get(name);
    if (channel !== undefined && this.isStillGood(name, channel)) {
      if (event === "presence_state" || event === "presence_diff") {
        if (channel.presenceKey !== null) {
          this.send(name, channel.joinRef, event, payload as Record<string, unknown>);
        }
      } else {
        this.send(name, null, "broadcast", { type: "broadcast", event, payload });
      }
    }
    if (event === "access.changed") {
      this.recheck(companyId).catch((error: unknown) => {
        console.error("live access check failed:", errorLogText(error));
      });
    }
  }

  /** Somebody's access changed. What this person may no longer hear stops here. */
  private async recheck(companyId: string): Promise<void> {
    const open = [...this.channels].filter(([, channel]) => channel.companyId === companyId);
    if (open.length === 0) return;
    const { userId } = open[0][1].listener;
    const allowed = new Set(
      await this.world.allowed(
        userId,
        open.map(([, { topic }]) => topic),
      ),
    );
    for (const [name, channel] of open) {
      if (!allowed.has(channel.topic) || channel.listener.userId !== userId) {
        this.closeChannel(name, channel, "phx_close", new RefusedError("Unauthorized"));
      }
    }
  }

  private isStillGood(name: string, channel: Channel): boolean {
    if (!hasEnded(channel.listener)) return true;
    this.closeChannel(name, channel, "phx_close", new RefusedError("Token has expired"));
    return false;
  }

  private closeEnded(): void {
    for (const [name, channel] of this.channels) this.isStillGood(name, channel);
  }

  private closeChannel(
    name: string,
    channel: Channel,
    event: "phx_close" | "phx_error",
    why?: RefusedError,
  ): void {
    if (this.channels.get(name) !== channel) return;
    this.channels.delete(name);
    if (channel.presenceKey !== null) {
      LiveSocket.later(this.rooms.get(channel.companyId), { do: "untrack", topic: channel.topic });
    }
    if (why !== undefined) {
      this.send(name, channel.joinRef, "system", {
        extension: "system",
        status: "error",
        message: why.message,
        channel: channel.topic,
      });
    }
    this.send(name, channel.joinRef, event, {}, channel.joinRef);
  }

  private static later(room: Promise<Line> | undefined, request: RoomRequest): void {
    room
      ?.then((line) => {
        ask(line, request);
      })
      .catch(() => undefined);
  }

  private reply(
    frame: Frame,
    status: "ok" | "error",
    response: Record<string, unknown> = {},
  ): void {
    if (frame.ref === null) return;
    this.send(frame.topic, frame.joinRef, "phx_reply", { status, response }, frame.ref);
  }

  private send(
    topic: string,
    joinRef: string | null,
    event: string,
    payload: Record<string, unknown>,
    ref: string | null = null,
  ): void {
    if (this.isOver) return;
    this.device.send(writeFrame(this.version, { joinRef, ref, topic, event, payload }));
  }
}

const ask = (room: Line, request: RoomRequest) => room.send(JSON.stringify(request));

const hasEnded = ({ expiresAt }: Listener) => expiresAt * 1000 <= Date.now();

function tokenOf({ payload }: Frame): string {
  return typeof payload.access_token === "string" ? payload.access_token : "";
}

/** The person's own id, whatever name the device asks for. */
function presenceKeyOf({ payload }: Frame, { userId }: Listener): string | null {
  const { config } = payload as { config?: { presence?: { enabled?: unknown } } };
  return config?.presence?.enabled === true ? userId : null;
}
