import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readFrame } from "./frames";
import { LiveRoomDO } from "./room";
import { LiveSocket } from "./socket";
import type { Listener } from "./socket";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const ELSEWHERE = "22222222-2222-4222-8222-222222222222";
const TOPIC = `company:${COMPANY}`;
const NUMBER = `${TOPIC}:number:33333333-3333-4333-8333-333333333333`;
const PRESENCE = `${NUMBER}:presence`;
const HOUR = 3600;

interface Heard {
  event: string;
  payload: Record<string, unknown>;
}

/** The rooms, the people and what each may hear, without a network. */
class World {
  readonly people = new Map<string, Listener>();
  readonly access = new Map<string, Set<string>>();
  readonly rooms = new Map<string, LiveRoomDO>();
  readonly lines: { close: () => void }[] = [];
  readonly allowed = vi.fn(async ({ userId }: Listener, topics: string[]) =>
    topics.filter((topic) => this.access.get(userId)?.has(topic)),
  );

  person(userId: string, topics: string[], seconds = HOUR): string {
    const token = `token-${this.people.size}`;
    this.people.set(token, {
      userId,
      sessionId: `session-${userId}`,
      aal: "aal2",
      expiresAt: Date.now() / 1000 + seconds,
    });
    this.access.set(userId, new Set(topics));
    return token;
  }

  room(companyId: string): LiveRoomDO {
    const known = this.rooms.get(companyId);
    if (known !== undefined) return known;
    const sockets: WebSocket[] = [];
    const ctx = { sockets, getWebSockets: () => sockets };
    const room = new LiveRoomDO(ctx as unknown as DurableObjectState, {});
    this.rooms.set(companyId, room);
    return room;
  }

  async enter(
    companyId: string,
    hears: { message(text: string): void; closed(): void },
  ): Promise<{ send(text: string): void; close(): void }> {
    const room = this.room(companyId);
    const { sockets } = (room as unknown as { ctx: { sockets: WebSocket[] } }).ctx;
    let kept: unknown = null;
    const inRoom = {
      send: hears.message,
      close: () => undefined,
      serializeAttachment: (value: unknown) => {
        kept = structuredClone(value);
      },
      deserializeAttachment: () => kept,
    } as unknown as WebSocket;
    sockets.push(inRoom);
    this.lines.push({ close: hears.closed });
    return {
      send: (text) => void room.webSocketMessage(inRoom, text),
      close: () => {
        sockets.splice(sockets.indexOf(inRoom), 1);
        void room.webSocketClose(inRoom);
      },
    };
  }

  device() {
    const heard: Heard[] = [];
    const closed: (number | undefined)[] = [];
    const socket = new LiveSocket(
      2,
      {
        send: (text) => heard.push(readFrame(2, text)!),
        close: (code) => closed.push(code),
      },
      {
        identify: async (token) => this.people.get(token) ?? null,
        allowed: this.allowed,
        enter: (companyId, hears) => this.enter(companyId, hears),
      },
    );
    let ref = 0;
    const say = (topic: string, event: string, payload: Record<string, unknown> = {}) => {
      ref += 1;
      return socket.receive(JSON.stringify([String(ref), String(ref), topic, event, payload]));
    };
    return {
      socket,
      heard,
      closed,
      say,
      join: (topic: string, token: string) =>
        say(`realtime:${topic}`, "phx_join", {
          access_token: token,
          config: { private: true, presence: { enabled: true, key: "anybody" } },
        }),
      events: () => heard.map(({ event }) => event),
      answers: () =>
        heard.filter(({ event }) => event === "phx_reply").map(({ payload }) => payload.status),
      broadcasts: () =>
        heard.filter(({ event }) => event === "broadcast").map(({ payload }) => payload.event),
    };
  }

  async publish(
    event: string,
    topic = TOPIC,
    companyId = COMPANY,
    payload?: Record<string, unknown>,
  ): Promise<void> {
    await this.room(companyId).publish([{ topic, event, payload: payload ?? { seq: 1 } }]);
    await settled();
  }

  /** What the database says when somebody's access changes (20261231220000). */
  moved(payload: Record<string, unknown> = {}): Promise<void> {
    return this.publish("access.moved", `${TOPIC}:access`, COMPANY, payload);
  }
}

/** Lets everything already promised happen. */
const settled = () => vi.advanceTimersByTimeAsync(0);

let world: World;

beforeEach(() => {
  vi.useFakeTimers();
  world = new World();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("who hears what", () => {
  it("passes a workspace's updates to the people in it", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    await world.publish("contact.updated");
    expect(device.answers()).toEqual(["ok"]);
    expect(device.broadcasts()).toEqual(["contact.updated"]);
  });

  it("refuses another workspace, and says nothing of what happens there", async () => {
    const device = world.device();
    const token = world.person("ann", [TOPIC]);
    await device.join(TOPIC, token);
    await device.join(`company:${ELSEWHERE}`, token);
    await world.publish("contact.updated", `company:${ELSEWHERE}`, ELSEWHERE);
    expect(device.answers()).toEqual(["ok", "error"]);
    expect(device.broadcasts()).toEqual([]);
  });

  it("keeps a topic in the same workspace from someone who didn't join it", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    await world.publish("message.created", NUMBER);
    expect(device.broadcasts()).toEqual([]);
  });

  it.each(["", "forged"])("refuses the token %j", async (token) => {
    const device = world.device();
    await device.join(TOPIC, token);
    expect(device.answers()).toEqual(["error"]);
    expect(world.allowed).not.toHaveBeenCalled();
  });

  it.each(["something", "company:", `other:${COMPANY}`, `company:${COMPANY}x`, `${TOPIC}:access`])(
    "refuses the topic %j without asking the database",
    async (topic) => {
      const device = world.device();
      await device.join(topic, world.person("ann", [topic]));
      expect(device.answers()).toEqual(["error"]);
      expect(world.allowed).not.toHaveBeenCalled();
    },
  );

  it("never passes on what a device tries to broadcast", async () => {
    const [one, two] = [world.device(), world.device()];
    const token = world.person("ann", [TOPIC]);
    await one.join(TOPIC, token);
    await two.join(TOPIC, token);
    await one.say(`realtime:${TOPIC}`, "broadcast", { event: "message.created" });
    await settled();
    expect(two.broadcasts()).toEqual([]);
  });
});

describe("when access ends", () => {
  it("goes quiet once the token has ended", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC], 60));
    vi.advanceTimersByTime(61_000);
    await world.publish("contact.updated");
    expect(device.broadcasts()).toEqual([]);
    expect(device.events()).toEqual(["phx_reply", "system", "phx_close"]);
  });

  it("carries on with a new token, and refuses somebody else's", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC], 60));
    const renewed = world.person("ann", [TOPIC], HOUR);
    await device.say(`realtime:${TOPIC}`, "access_token", { access_token: renewed });
    vi.advanceTimersByTime(61_000);
    await world.publish("contact.updated");
    expect(device.broadcasts()).toEqual(["contact.updated"]);

    const other = world.person("bob", [TOPIC]);
    await device.say(`realtime:${TOPIC}`, "access_token", { access_token: other });
    expect(device.events().at(-1)).toBe("phx_close");
  });

  it("stops at once for somebody taken out of the workspace", async () => {
    const [removed, stays] = [world.device(), world.device()];
    await removed.join(TOPIC, world.person("ann", [TOPIC]));
    await stays.join(TOPIC, world.person("bob", [TOPIC]));
    world.access.set("ann", new Set());
    await world.moved({ user_id: "ann" });
    await vi.advanceTimersByTimeAsync(1);
    await world.publish("contact.updated");
    expect(removed.broadcasts()).toEqual([]);
    expect(removed.events().at(-1)).toBe("phx_close");
    expect(stays.broadcasts()).toEqual(["contact.updated"]);
  });

  it.each([
    ["the workspace changes for everybody", () => world.moved(), 2000],
    ["a number's crew changes", () => world.publish("access.changed"), 2000],
    ["nothing said so", async () => undefined, 6 * 60_000],
  ])("stops soon when %s", async (_when, happens, wait) => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    world.access.set("ann", new Set());
    await happens();
    for (let passed = 0; passed < wait; passed += 20_000) {
      await device.say("phoenix", "heartbeat");
      await vi.advanceTimersByTimeAsync(Math.min(20_000, wait));
    }
    expect(device.events()).toContain("phx_close");
  });

  it("closes what it can't check again", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    await settled();
    world.allowed.mockRejectedValue(new Error("away"));
    await world.moved();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(device.events().at(-1)).toBe("phx_error");
  });

  it("notices access that ended while the topic was being joined", async () => {
    const device = world.device();
    const token = world.person("ann", [TOPIC]);
    world.allowed.mockImplementationOnce(async (_listener, topics) => {
      world.access.set("ann", new Set());
      return topics;
    });
    await device.join(TOPIC, token);
    await vi.advanceTimersByTimeAsync(1);
    expect(device.events()).toEqual(["phx_reply", "system", "phx_close"]);
  });

  it("tells the device to ask again when the room is lost", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    world.lines[0].close();
    expect(device.events().at(-1)).toBe("phx_error");
  });
});

describe("who is here", () => {
  const track = (device: ReturnType<World["device"]>, payload: Record<string, unknown>) =>
    device.say(`realtime:${PRESENCE}`, "presence", { type: "presence", event: "track", payload });

  it("names each person by their own id, whatever the device says", async () => {
    const [ann, bob] = [world.device(), world.device()];
    await ann.join(PRESENCE, world.person("ann", [PRESENCE]));
    await track(ann, { user_id: "bob", typing: true, extra: { any: "thing" } });
    await settled();
    await bob.join(PRESENCE, world.person("bob", [PRESENCE]));
    await settled();
    const state = bob.heard.find(({ event }) => event === "presence_state");
    expect(state?.payload).toMatchObject({ ann: { metas: [{ user_id: "ann", typing: true }] } });
    expect(JSON.stringify(state?.payload)).not.toContain("extra");
  });

  it("says who left when a device goes away", async () => {
    const [ann, bob] = [world.device(), world.device()];
    await ann.join(PRESENCE, world.person("ann", [PRESENCE]));
    await bob.join(PRESENCE, world.person("bob", [PRESENCE]));
    await track(ann, { typing: false });
    await settled();
    ann.socket.over();
    await settled();
    const { event, payload } = bob.heard.at(-1)!;
    expect(event).toBe("presence_diff");
    expect(Object.keys(payload.leaves as object)).toEqual(["ann"]);
  });
});

describe("a device that asks too much", () => {
  it("checks everything asked for together in one question", async () => {
    const device = world.device();
    const topics = [TOPIC, NUMBER, PRESENCE];
    const token = world.person("ann", topics);
    await Promise.all(topics.map((topic) => device.join(topic, token)));
    expect(device.answers()).toEqual(["ok", "ok", "ok"]);
    expect(world.allowed.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("leaves its old line behind when it has to join again", async () => {
    const device = world.device();
    const token = world.person("ann", [TOPIC]);
    await device.join(TOPIC, token);
    world.allowed.mockRejectedValue(new Error("the database is away"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(device.events()).toContain("phx_error");
    world.allowed.mockImplementation(async (_, topics) => topics);
    await device.join(TOPIC, token);
    device.heard.length = 0;
    await world.publish("contact.updated");
    expect(device.events()).toEqual(["broadcast"]);
    world.lines[0].close();
    expect(device.events()).toEqual(["broadcast"]);
  });

  it("closes on a message that is too long", async () => {
    const device = world.device();
    await device.socket.receive("x".repeat(40_000));
    expect(device.closed).toEqual([1009]);
  });

  it("closes a connection that never joins anything", async () => {
    const device = world.device();
    await vi.advanceTimersByTimeAsync(45_000);
    await device.say("phoenix", "heartbeat");
    await vi.advanceTimersByTimeAsync(50_000);
    expect(device.closed).toEqual([1008]);
  });

  it("closes a connection that has gone silent", async () => {
    const device = world.device();
    await device.join(TOPIC, world.person("ann", [TOPIC]));
    await vi.advanceTimersByTimeAsync(130_000);
    expect(device.closed).toEqual([1008]);
  });

  it("asks the database only about topics that could exist", async () => {
    const device = world.device();
    const token = world.person("ann", [TOPIC]);
    await Promise.all([TOPIC, "junk", `${TOPIC}:junk`].map((topic) => device.join(topic, token)));
    expect(world.allowed.mock.calls.flatMap(([, topics]) => topics)).not.toContain("junk");
    expect(world.allowed.mock.calls.flatMap(([, topics]) => topics)).not.toContain(`${TOPIC}:junk`);
  });

  it("closes on a flood of messages, and on endless refusals", async () => {
    const [flood, stubborn] = [world.device(), world.device()];
    for (let i = 0; i <= 1200; i += 1) await flood.say("phoenix", "heartbeat");
    for (let i = 0; i <= 200; i += 1) await stubborn.join(TOPIC, "forged");
    expect(flood.closed).toEqual([1008]);
    expect(stubborn.closed).toEqual([1008]);
  });
});
