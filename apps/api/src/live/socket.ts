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
 * token it was asked for with is good. It is checked again when the device brings
 * a new one, whenever somebody's access changes, and every few minutes besides.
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
  sessionId: string | null;
  /** Whether they signed in with a second step. */
  aal: string;
  /** When the token ends, in seconds. */
  expiresAt: number;
}

export interface LiveWorld {
  /** Who a token belongs to, or null for a token that isn't good. */
  identify(token: string): Promise<Listener | null>;
  /** Which of these topics somebody may listen to. */
  allowed(listener: Listener, topics: string[]): Promise<string[]>;
  /** A connection to a workspace's room. */
  enter(companyId: string, hears: { message(text: string): void; closed(): void }): Promise<Line>;
}

const PREFIX = "realtime:";
const UUID = String.raw`[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}`;
const COMPANY_TOPIC = new RegExp(`^company:(${UUID})(?::number:${UUID}(?::presence)?)?$`, "iu");
const PRESENCE = ":presence";
/** Where the database says that somebody's access changed. No device can join it. */
const ACCESS = ":access";

const LONGEST_MESSAGE = 16_384;
const MOST_TOPICS = 500;
const MOST_PRESENCE = 10;
const MOST_WAITING = 1_000_000;
const MOST_MESSAGES_A_MINUTE = 1200;
const MOST_REFUSALS = 200;

const TICK_MS = 30_000;
/** A connection that has joined nothing for this long isn't one of the apps. */
const TIME_TO_JOIN_MS = 60_000;
/** The apps say something every 25 to 30 seconds. */
const LONGEST_SILENCE_MS = 100_000;
const CHECK_AGAIN_MS = 5 * 60_000;
/** Spreads the questions when a whole workspace has to be checked. */
const SPREAD_MS = 2000;

/** What the apps say about themselves, and no more. */
const PRESENCE_FIELDS = ["display_name", "conversation_id", "typing", "at"];
const LONGEST_FIELD = 200;

interface Channel {
  joinRef: string | null;
  topic: string;
  companyId: string;
  listener: Listener;
  token: string;
  /** The name this device goes by here, or null when it isn't told who is here. */
  presenceKey: string | null;
  /** Whether this device has said it is here. */
  isPresent: boolean;
}

export class LiveSocket {
  private readonly version: FrameVersion;
  private readonly device: Line;
  private readonly world: LiveWorld;

  /** By the topic as the device writes it. */
  private readonly channels = new Map<string, Channel>();
  private readonly rooms = new Map<string, Promise<Line>>();
  /** Workspaces to ask about again, and when that happens. */
  private readonly rechecks = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ticking: ReturnType<typeof setInterval>;
  /** Workspaces whose access moved while topics were being joined. */
  private readonly unsure = new Set<string>();
  private waiting: Frame[] = [];
  private waitingLength = 0;
  private isWorking = false;
  private isOver = false;

  private emptySince = Date.now();
  private heardAt = Date.now();
  private checkedAt = Date.now();
  private messages = 0;
  private messagesSince = Date.now();
  private refusals = 0;

  constructor(version: FrameVersion, device: Line, world: LiveWorld) {
    this.version = version;
    this.device = device;
    this.world = world;
    this.ticking = setInterval(() => {
      this.tick();
    }, TICK_MS);
  }

  /** A message from the device. Settles once everything waiting is answered. */
  async receive(message: string): Promise<void> {
    if (this.isOver) return;
    if (message.length > LONGEST_MESSAGE) {
      this.end(1009, "too long");
      return;
    }
    this.heardAt = Date.now();
    if (this.heardAt - this.messagesSince > 60_000) {
      this.messages = 0;
      this.messagesSince = this.heardAt;
    }
    this.messages += 1;
    if (this.messages > MOST_MESSAGES_A_MINUTE) {
      this.end(1008, "too much at once");
      return;
    }
    const frame = readFrame(this.version, message);
    if (frame === null) return;
    if (frame.topic === "phoenix") {
      this.closeEnded();
      this.reply(frame, "ok");
      return;
    }
    this.waitingLength += message.length;
    if (this.waitingLength > MOST_WAITING) {
      this.end(1008, "too much at once");
      return;
    }
    this.waiting.push(frame);
    await this.work();
  }

  /** The device is gone. */
  over(): void {
    this.isOver = true;
    clearInterval(this.ticking);
    for (const timer of this.rechecks.values()) clearTimeout(timer);
    this.rechecks.clear();
    this.waiting = [];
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

  /** What has to happen whether or not the device says anything. */
  private tick(): void {
    const now = Date.now();
    this.closeEnded();
    if (this.channels.size > 0) this.emptySince = now;
    if (now - this.heardAt > LONGEST_SILENCE_MS || now - this.emptySince > TIME_TO_JOIN_MS) {
      this.end(1008, "nobody is listening");
      return;
    }
    if (now - this.checkedAt < CHECK_AGAIN_MS) return;
    this.checkedAt = now;
    for (const companyId of this.companies()) this.recheckSoon(companyId, SPREAD_MS);
  }

  private companies(): Set<string> {
    return new Set([...this.channels.values()].map(({ companyId }) => companyId));
  }

  /** Answers in the order asked. What arrived together is checked together. */
  private async work(): Promise<void> {
    if (this.isWorking) return;
    this.isWorking = true;
    try {
      while (this.waiting.length > 0 && !this.isOver) {
        const batch = this.waiting;
        this.waiting = [];
        this.waitingLength = 0;
        // oxlint-disable-next-line no-await-in-loop -- in the order asked
        await this.answer(batch);
        for (const companyId of this.unsure) this.recheckSoon(companyId, 0);
        this.unsure.clear();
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
    const topicsOf = async (token: string, listener: Listener) => {
      const topics = frames
        .filter((frame) => tokenOf(frame) === token)
        .map(({ topic }) => topic.slice(PREFIX.length))
        .filter((topic) => COMPANY_TOPIC.test(topic));
      return new Set(await this.world.allowed(listener, [...new Set(topics)]));
    };

    return async (frame) => {
      const token = tokenOf(frame);
      const listener = await identify(token);
      if (listener === null || hasEnded(listener)) {
        throw new RefusedError("InvalidJWTToken: Token has expired");
      }
      const topics = asked.get(token) ?? topicsOf(token, listener);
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
      // An access change that came before this connection reached the room went unheard.
      if (!this.rooms.has(companyId)) this.recheckSoon(companyId, 0);
      const room = await this.room(companyId);
      if (this.isOver) return;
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
        isPresent: false,
      });
      this.reply(frame, "ok", { postgres_changes: [] });
      if (presenceKey !== null) ask(room, { do: "who", topic });
    } catch (error) {
      if (error instanceof RefusedError) this.refusals += 1;
      else console.error("live join failed:", errorLogText(error));
      this.reply(frame, "error", {
        reason: error instanceof RefusedError ? error.message : "UnableToConnect: try again",
      });
      if (this.refusals > MOST_REFUSALS) this.end(1008, "too much at once");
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
      channel.isPresent = false;
      LiveSocket.later(room, { do: "untrack", topic });
    } else if (frame.payload.event === "track") {
      const present = [...this.channels.values()].filter(({ isPresent }) => isPresent);
      if (!channel.isPresent && present.length >= MOST_PRESENCE) return;
      channel.isPresent = true;
      LiveSocket.later(room, {
        do: "track",
        topic,
        key,
        meta: presenceOf(frame.payload.payload, channel.listener),
      });
    }
    this.reply(frame, "ok");
  }

  private async room(companyId: string): Promise<Line> {
    const known = this.rooms.get(companyId);
    if (known !== undefined) return known;
    // Only the line in use counts. One that was let go may still say something.
    const isInUse = () => this.rooms.get(companyId) === entering;
    const entering = this.world.enter(companyId, {
      message: (text) => {
        if (isInUse()) this.hear(companyId, text);
      },
      closed: () => {
        if (isInUse()) this.lost(companyId);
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

  /** A topic that has gone silent, or can't be checked: the device has to ask again. */
  private lost(companyId: string): void {
    const room = this.rooms.get(companyId);
    this.rooms.delete(companyId);
    room?.then((line) => line.close()).catch(() => undefined);
    for (const [name, channel] of this.channels) {
      if (channel.companyId === companyId) this.closeChannel(name, channel, "phx_error");
    }
  }

  private hear(companyId: string, text: string): void {
    const { topic, event, payload } = JSON.parse(text) as LiveUpdate;
    if (topic.endsWith(ACCESS)) {
      const { user_id: who } = payload as { user_id?: string };
      const isHere = [...this.channels.values()].some(({ listener }) => listener.userId === who);
      if (who === undefined) this.recheckSoon(companyId, SPREAD_MS);
      else if (isHere || this.isWorking) this.recheckSoon(companyId, 0);
      return;
    }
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
    if (event === "access.changed") this.recheckSoon(companyId, SPREAD_MS);
  }

  /** Asks again within `spread`. What changes meanwhile is covered by the same question. */
  private recheckSoon(companyId: string, spread: number, tries = 1): void {
    const waits = this.rechecks.get(companyId);
    if (waits !== undefined) {
      if (spread > 0) return;
      clearTimeout(waits);
    }
    const timer = setTimeout(() => {
      this.rechecks.delete(companyId);
      // What is being joined right now may have been checked before the change.
      if (this.isWorking) this.unsure.add(companyId);
      this.recheck(companyId).catch((error: unknown) => {
        console.error("live access check failed:", errorLogText(error));
        if (tries < 3) this.recheckSoon(companyId, SPREAD_MS, tries + 1);
        else this.lost(companyId);
      });
    }, Math.random() * spread);
    this.rechecks.set(companyId, timer);
  }

  /** What this person may no longer hear stops here. */
  private async recheck(companyId: string): Promise<void> {
    const open = [...this.channels].filter(([, channel]) => channel.companyId === companyId);
    const tokens = new Map(open.map(([, { token, listener }]) => [token, listener]));
    await Promise.all(
      [...tokens].map(async ([token, listener]) => {
        const asked = open.filter(([, channel]) => channel.token === token);
        const topics = asked.map(([, { topic }]) => topic);
        const allowed = new Set(await this.world.allowed(listener, topics));
        for (const [name, channel] of asked) {
          if (!allowed.has(channel.topic)) {
            this.closeChannel(name, channel, "phx_close", new RefusedError("Unauthorized"));
          }
        }
      }),
    );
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

/** What a device says about its person, who is always themselves. */
function presenceOf(said: unknown, { userId }: Listener): Record<string, unknown> {
  const fields = (typeof said === "object" && said !== null ? said : {}) as Record<string, unknown>;
  const kept = PRESENCE_FIELDS.filter((field) => {
    const { [field]: value } = fields;
    return typeof value === "string"
      ? value.length <= LONGEST_FIELD
      : value === null || typeof value === "number" || typeof value === "boolean";
  });
  return { ...Object.fromEntries(kept.map((field) => [field, fields[field]])), user_id: userId };
}

/** The person's own id, whatever name the device asks for. */
function presenceKeyOf({ payload }: Frame, { userId }: Listener): string | null {
  const { config } = payload as { config?: { presence?: { enabled?: unknown } } };
  return config?.presence?.enabled === true ? userId : null;
}
