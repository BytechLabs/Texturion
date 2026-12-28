/**
 * Calls v3 (#170 §15.2 + §15.3) — the DO SHELL + the three founder sequences
 * as deterministic end-to-end regressions. Drives the real CallSessionDO
 * against an in-memory storage double and a fake runtime (no Telnyx, no
 * PostgREST — the cloudflare:workers base is the §15.2 aliased double).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildMemberRingState, buildVoicemailState } from "../messaging/inbound-ring";
import type { TelnyxEvent } from "../messaging/types";

import { DIAL_BATCH_SIZE } from "./transitions";
import { CallSessionDO } from "./session-do";
import type { AdoptionRow } from "./runtime";
import type { OutboundInitiatedContext } from "./transitions";
import {
  buildOutboundPlacerState,
  buildOutboundState,
  OUTBOUND_CUSTOMER_STATE,
} from "../messaging/voice-webhook";

// #251: the storage double and the runtime fake now live beside this file,
// so the workerd load harness drives the SAME fake rather than a second one
// written to agree with itself. See session-do-fake.ts.
import { ctx, makeRuntime, makeStorage, SESSION } from './session-do-fake';
import type { FakeConfig } from './session-do-fake';

function makeDO(config: FakeConfig) {
  const store = makeStorage();
  const { runtime, calls } = makeRuntime(config);
  const instance = new CallSessionDO({ storage: store.storage, waitUntil: vi.fn() } as never, {} as never);
  instance.installRuntime(runtime);
  return { instance, calls, store, runtime };
}

/** Rebuild a DO on the SAME storage — simulates isolate eviction. */
function reviveDO(store: ReturnType<typeof makeStorage>, config: FakeConfig) {
  const { runtime, calls } = makeRuntime(config);
  const instance = new CallSessionDO({ storage: store.storage, waitUntil: vi.fn() } as never, {} as never);
  instance.installRuntime(runtime);
  return { instance, calls };
}

function initiatedEvent(id: string): TelnyxEvent {
  return {
    data: {
      id,
      event_type: "call.initiated",
      payload: { call_control_id: "cust-ccid", call_session_id: SESSION, direction: "incoming", to: "+19995000", from: "+15551000" } as never,
    },
  };
}

/**
 * #309: the voicemail pipeline leg reporting that the greeting finished —
 * `call.playback.ended` for a recording, `call.speak.ended` for TTS. The DO
 * must treat them identically or a recorded greeting never reaches the beep.
 */
function vmiEvent(eventType: string): TelnyxEvent {
  return {
    data: {
      id: `vmi-${eventType}`,
      event_type: eventType,
      payload: {
        call_control_id: "cust-ccid",
        call_session_id: SESSION,
        client_state: buildVoicemailState("+15551000"),
      },
    },
  };
}

function memberAnsweredEvent(id: string, ccid: string): TelnyxEvent {
  return {
    data: {
      id,
      event_type: "call.answered",
      payload: {
        call_control_id: ccid,
        client_state: buildMemberRingState({ sessionId: SESSION, userId: "u1", caller: "+15551000", inboundCcid: "cust-ccid" }),
        to: "sip:s1@sip.telnyx.com",
      } as never,
    },
  };
}

function memberHangupEvent(id: string, ccid: string): TelnyxEvent {
  return {
    data: {
      id,
      event_type: "call.hangup",
      payload: {
        call_control_id: ccid,
        client_state: buildMemberRingState({ sessionId: SESSION, userId: "u1", caller: "+15551000", inboundCcid: "cust-ccid" }),
        to: "sip:s1@sip.telnyx.com",
      } as never,
    },
  };
}

function inboundHangupEvent(id: string, tag: "bri" | "vmi" | "untagged"): TelnyxEvent {
  const clientState =
    tag === "bri" ? btoa("bri||2026-01-01T00:00:00.000Z") : (tag === "vmi" ? btoa("vmi|") : undefined);
  return {
    data: {
      id,
      event_type: "call.hangup",
      payload: { call_control_id: "cust-ccid", call_session_id: SESSION, direction: "incoming", client_state: clientState },
    },
  };
}

async function snapshot(instance: CallSessionDO) {
  return instance.snapshot(SESSION);
}

// ---- #211 outbound (oc) helpers --------------------------------------------

/** The server session id S — a valid UUID (part-4 must pass parseOutboundSessionId).
 *  Deliberately != the Telnyx call_session_id below, to pin the S-vs-T split. */
const OUTBOUND_S = "11111111-1111-4111-8111-111111111111";
const OUTBOUND_CUSTOMER = "+15551234567";
const OC_STATE = buildOutboundState(
  OUTBOUND_CUSTOMER_STATE,
  OUTBOUND_CUSTOMER,
  "nonce-1",
  OUTBOUND_S,
);

function ocCtx(overrides: Partial<OutboundInitiatedContext> = {}): OutboundInitiatedContext {
  return {
    callSessionId: OUTBOUND_S,
    customerCcid: "oc-ccid",
    companyId: "co1",
    phoneNumberId: "pn1",
    userId: "placer-1",
    placerSipUsername: "placer-sip",
    customer: OUTBOUND_CUSTOMER,
    businessNumberE164: "+19995000",
    ...overrides,
  };
}

function ocEvent(id: string, eventType: string, extra: Record<string, unknown> = {}): TelnyxEvent {
  return {
    data: {
      id,
      event_type: eventType,
      payload: {
        call_control_id: "oc-ccid",
        // Telnyx's own session id — differs from S; the DO must NEVER key on it.
        call_session_id: "telnyx-T-9999",
        direction: "outgoing",
        to: OUTBOUND_CUSTOMER,
        from: "+19995000",
        client_state: OC_STATE,
        ...extra,
      } as never,
    },
  };
}

/** #213: an op (placer) leg event. Its ccid is the fake dial's first result
 *  ("cc0" — the mint dials exactly one op leg), and it carries the op tag. */
function opEvent(id: string, eventType: string, ccid = "cc0"): TelnyxEvent {
  return {
    data: {
      id,
      event_type: eventType,
      payload: {
        call_control_id: ccid,
        call_session_id: "telnyx-T-op",
        direction: "outgoing",
        to: "sip:placer-sip@sip.telnyx.com",
        from: "+19995000",
        client_state: buildOutboundPlacerState(OUTBOUND_S, "placer-1"),
      } as never,
    },
  };
}

/** An adopted outbound calls row (direction outbound). */
function outboundRow(overrides: Partial<AdoptionRow> = {}): AdoptionRow {
  return {
    callSessionId: OUTBOUND_S,
    companyId: "co1",
    phoneNumberId: "pn1",
    callerE164: OUTBOUND_CUSTOMER,
    outcome: null,
    answeredAt: null,
    answeredByUserId: "placer-1",
    startedAtMs: Date.now(),
    customerCallControlId: "oc-ccid",
    direction: "outbound",
    companyName: "Acme",
    greeting: null,
    businessNumberE164: "+19995000",
    ledgerLegs: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-17T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

// ---- shell tests -----------------------------------------------------------

describe("CallSessionDO — admission + serialization (§4.1)", () => {
  it("T1d RING-START dials, pushes, mirrors ringing, arms the ring alarm", async () => {
    const { instance, calls, store } = makeDO({ initiated: ctx() });
    const stamp = await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    expect(stamp).toBe(true);
    expect(calls.dials).toHaveLength(1);
    // CALLS-CLIENT-V2 §3.2: the DO (T1d/T4) dial receives the call_session_id so
    // runtime.ts stamps it as the X-Loonext-Session custom SIP header.
    expect(calls.dials[0].sessionId).toBe(SESSION);
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("ringing");
    expect(store.getAlarmAt()).not.toBeNull();
  });

  it("snapshot rides the FIFO — observes the completed transition (§17.3)", async () => {
    const { instance } = makeDO({ initiated: ctx() });
    // Fire the event and the snapshot without awaiting between: both enqueue.
    const p1 = instance.onTelnyxEvent(initiatedEvent("e1"));
    const p2 = snapshot(instance);
    const [, snap] = await Promise.all([p1, p2]);
    expect(snap?.state).toBe("ringing"); // snapshot saw the completed T1
  });

  it("duplicate event id is a dedup no-op (idempotent)", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle();
    const dialsBefore = calls.dials.length;
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle(); // replay
    expect(calls.dials).toHaveLength(dialsBefore);
  });
});

describe("CallSessionDO — §4.1 step-1 admission is ONE durable commit", () => {
  /**
   * `seen` and `journal` must land in a SINGLE storage transaction. As two
   * sequential puts, a crash between them left the event marked seen with no
   * journal — the provider retry then reads as a dedup, the edge stamps
   * processed_at, and the §11 sweeper (unstamped rows only) never replays it.
   * The webhook is swallowed for good.
   */
  it("commits `seen` and `journal` in the same put, never one without the other", async () => {
    const { instance, store } = makeDO({ initiated: ctx() });
    const puts: string[][] = [];
    const realPut = store.storage.put.bind(store.storage);
    store.storage.put = async (
      keyOrEntries: string | Record<string, unknown>,
      value?: unknown,
    ) => {
      puts.push(
        typeof keyOrEntries === "string"
          ? [keyOrEntries]
          : Object.keys(keyOrEntries).toSorted(),
      );
      return realPut(keyOrEntries, value);
    };

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    // The admission write carries BOTH keys together; no put ever writes
    // `seen` on its own (that is precisely the swallowing window).
    expect(puts).toContainEqual(["journal", "seen"]);
    expect(puts).not.toContainEqual(["seen"]);
  });

  it("the dedup mark survives an eviction, so a provider retry stays a no-op", async () => {
    const { instance, store } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle();

    // `seen` is durable, not just in-memory: a fresh isolate on the same
    // storage must still recognise the replay.
    expect(store.map.get("seen")).toEqual(["e1", "e2"]);
    const revived = reviveDO(store, { initiated: ctx() });
    await revived.instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    expect(revived.calls.dials).toHaveLength(0);
  });

  it("records head.effects onto the journal in the same commit as the machine", async () => {
    // The reduce step persists {machine, journal} together. Split, a resume
    // would re-reduce the ALREADY-MUTATED machine and — the reducers not being
    // idempotent — derive a different, usually empty, effect list, silently
    // dropping the dial/answer/mirror the first reduction produced.
    const { instance, store } = makeDO({ initiated: ctx() });
    const puts: string[][] = [];
    const realPut = store.storage.put.bind(store.storage);
    store.storage.put = async (
      keyOrEntries: string | Record<string, unknown>,
      value?: unknown,
    ) => {
      puts.push(
        typeof keyOrEntries === "string"
          ? [keyOrEntries]
          : Object.keys(keyOrEntries).toSorted(),
      );
      return realPut(keyOrEntries, value);
    };

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    // The FIRST write that carries the machine is the combined one: the reduce
    // step never persists the mutated machine ahead of the journal that records
    // what that reduction produced. (Later standalone `machine` puts are the
    // effect-execution saves — e.g. stamping a dial's ccid — which are not part
    // of the reduce step.)
    const firstMachineWrite = puts.find((keys) => keys.includes("machine"));
    expect(firstMachineWrite).toEqual(["journal", "machine"]);
  });
});

describe("CallSessionDO — journal resume after eviction (§4.1)", () => {
  it("a crash mid-effects resumes on the next admission and completes", async () => {
    // pushFanout throws → the T1 transition fails mid-effects, leaving an
    // unfinished journal.
    let boom = true;
    const { instance, store } = makeDO({ initiated: ctx(), pushFanoutThrows: () => boom });

    /*
     * #617: the ACK SUCCEEDS, and that is the point rather than a concession.
     *
     * This used to assert a rejection, on the reasoning that a failed cascade
     * should deny the edge its `processed_at` stamp so the webhook retry brings
     * the event back. But the event is not lost — it was committed to the
     * journal before a single effect ran, and the resume alarm was armed in the
     * same breath. Telnyx has nothing to give us that we do not already hold.
     *
     * Rejecting also had a cost the old contract hid: it asked the carrier to
     * re-deliver an event we had durably accepted, and a re-delivery races the
     * resume. One recovery mechanism is better than two, and the journal is the
     * one that works when the failure is an eviction rather than an exception.
     */
    await expect(instance.onTelnyxEvent(initiatedEvent("e1"))).resolves.toBe(true);
    await instance.whenIdle();
    expect(store.map.has("journal")).toBe(true);

    // Revive on the same storage with a healthy runtime; any admission resumes.
    boom = false;
    const revived = reviveDO(store, { initiated: ctx() });
    const snap = await revived.instance.snapshot(SESSION);
    expect(snap?.state).toBe("ringing");
    expect(store.map.has("journal")).toBe(true);
    await revived.instance.alarm();
    expect(store.map.has("journal")).toBe(false);
  });

  it("skips an effect that has failed three times across isolate restarts", async () => {
    const config = { initiated: ctx(), pushFanoutThrows: () => true };
    const { instance, store } = makeDO(config);
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    const revived = reviveDO(store, config);
    await expect(revived.instance.alarm()).rejects.toThrow("fanout boom");
    await expect(snapshot(revived.instance)).resolves.toMatchObject({ state: "ringing" });
    expect(store.map.has("journal")).toBe(true);
    await revived.instance.alarm();

    expect(revived.calls.errorCount).toBe(1);
    expect(store.map.has("journal")).toBe(false);
  });
});

describe("CallSessionDO — adoption (§7.5)", () => {
  it("an empty DO adopts an in-flight ringing row and continues", async () => {
    const row: AdoptionRow = {
      callSessionId: SESSION,
      companyId: "co1",
      phoneNumberId: "pn1",
      callerE164: "+15551000",
      outcome: null,
      answeredAt: null,
      answeredByUserId: null,
      startedAtMs: Date.now(),
      customerCallControlId: "cust-ccid",
      direction: "inbound",
      companyName: "Acme",
      greeting: null,
      businessNumberE164: "+19995000",
      ledgerLegs: [],
    };
    const { instance } = makeDO({ adoptionRow: row });
    // A vmi speak.ended as the first v3 event on an empty DO.
    const snap = await instance.snapshot(SESSION);
    expect(snap).toBeNull(); // no machine yet (snapshot doesn't adopt)
    // An inbound hangup adopts (row exists) then terminates.
    const stamp = await instance.onTelnyxEvent(inboundHangupEvent("h1", "untagged"));
    await instance.whenIdle();
    expect(stamp).toBe(true);
    const after = await instance.snapshot(SESSION);
    expect(after?.state).toBe("ended_missed");
  });

  it("no row → a no-row inbound hangup returns stamp=false (§7.5.1, sweeper replay)", async () => {
    const { instance } = makeDO({ adoptionRow: null });
    const stamp = await instance.onTelnyxEvent(inboundHangupEvent("h1", "untagged"));
    await instance.whenIdle();
    expect(stamp).toBe(false);
  });
});

describe("CallSessionDO — forgery gate (§7.7, review R2-B3)", () => {
  it("a forged brm answer with no pending record → defensive hangup + warning, NO answer", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    // Forged: an unknown ccid for a different user with no pending/ambiguous record.
    const forged: TelnyxEvent = {
      data: {
        id: "f1",
        event_type: "call.answered",
        payload: {
          call_control_id: "forged-ccid",
          client_state: buildMemberRingState({ sessionId: SESSION, userId: "attacker", caller: "+15551000", inboundCcid: "cust-ccid" }),
          to: "sip:evil@sip.telnyx.com",
        } as never,
      },
    };
    await instance.onTelnyxEvent(forged);
    await instance.whenIdle();
    expect(calls.answersInbound).toHaveLength(0); // NEVER answered into a forged leg
    expect(calls.hangups).toContain("forged-ccid"); // defensively hung up
    expect(calls.warnings.some((m) => m.includes("orphan brm"))).toBe(true);
  });
});

describe("CallSessionDO — decline (#171)", () => {
  it("solo decline → cancels the leg, drops the avenue, answers voicemail; always-200 declined:true", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle(); // dials cc0 for u1
    const reply = await instance.decline({ sessionId: SESSION, userId: "u1" });
    expect(reply).toEqual({ declined: true, state: "voicemail_greeting" });
    expect(calls.hangups).toContain("cc0"); // decliner's ring leg hung up
    expect(calls.answersVm).toHaveLength(1); // no avenue left → voicemail
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("voicemail_greeting");
  });

  it("multi-member decline → others keep ringing, NO voicemail", async () => {
    const { instance, calls } = makeDO({
      initiated: ctx({
        dialTargets: [
          { userId: "u1", sipUsername: "s1" },
          { userId: "u2", sipUsername: "s2" },
        ],
        pushAudience: ["u1", "u2"],
      }),
    });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle(); // cc0=u1, cc1=u2
    const reply = await instance.decline({ sessionId: SESSION, userId: "u1" });
    expect(reply).toEqual({ declined: true, state: "ringing" });
    expect(calls.hangups).toContain("cc0"); // u1's leg canceled
    expect(calls.answersVm).toHaveLength(0); // caller still ringing u2
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("ringing");
  });

  it("decline of an already-answered session → idempotent 200 {declined:false}", async () => {
    const { instance } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle(); // → answered
    const reply = await instance.decline({ sessionId: SESSION, userId: "u1" });
    expect(reply).toEqual({ declined: false, state: "answered", reason: "not_ringing" });
  });

  it("decline against an empty DO with no row → {declined:false} (never throws)", async () => {
    const { instance } = makeDO({ adoptionRow: null });
    const reply = await instance.decline({ sessionId: SESSION, userId: "u1" });
    expect(reply).toEqual({ declined: false, state: "ended_missed", reason: "not_ringing" });
  });

  it("a declined member is never re-rung by a later ring-me within the session", async () => {
    const { instance, calls } = makeDO({
      initiated: ctx({
        dialTargets: [
          { userId: "u1", sipUsername: "s1" },
          { userId: "u2", sipUsername: "s2" },
        ],
        pushAudience: ["u1", "u2"],
      }),
    });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.decline({ sessionId: SESSION, userId: "u1" });
    const dialsBefore = calls.dials.length;
    const rm = await instance.ringMe({ sessionId: SESSION, userId: "u1", sipUsername: "s1", noLocalLeg: true });
    expect(rm).toMatchObject({ rang: false, reason: "declined" });
    expect(calls.dials).toHaveLength(dialsBefore); // no re-dial for the decliner
  });
});

describe("CallSessionDO (#208 F4): dead-customer-leg teardown", () => {
  it("owner death where the customer leg is ALREADY dead synthesizes the terminal (no 4h outcome-null wedge)", async () => {
    const { instance, calls } = makeDO({
      initiated: ctx(),
      // The T7 teardown's hangup of the customer leg discriminates "dead":
      // the leg was already gone, so no bri webhook will ever run T8.
      hangupResult: (ccid) => (ccid === "cust-ccid" ? "dead" : "ok"),
    });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle(); // → answered
    // The owner's leg dies with NO intent live → T7 hangs up the customer leg.
    await instance.onTelnyxEvent(memberHangupEvent("e3", "cc0"));
    await instance.whenIdle();
    expect(calls.hangups).toContain("cust-ccid"); // the teardown DID try
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("ended_answered"); // synthesized, not stranded
    expect(calls.terminalMerges).toContain("synthetic:answered");
    expect(calls.mirrors.some((m) => m.state === "ended_answered")).toBe(true);
  });

  it("counterfactual: a LIVE customer leg is not synthesized (its own bri hangup runs T8)", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() }); // hangup → "ok"
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberHangupEvent("e3", "cc0"));
    await instance.whenIdle();
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("answered"); // the bri hangup will run T8
    expect(calls.terminalMerges).toHaveLength(0);
  });
});

// ---- THE THREE FOUNDER SEQUENCES (§15.3) -----------------------------------

describe("Founder sequence 1 — FOREGROUND (banner never vanishes → answer)", () => {
  it("initiated → member answers → answered; NO voicemail ever fires", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    // The engine leg was dialed (ccid cc0). The member answers it.
    await instance.onTelnyxEvent(memberAnsweredEvent("e2", "cc0"));
    await instance.whenIdle();
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("answered");
    expect(snap?.answered_by_user_id).toBe("u1");
    expect(calls.answersVm).toHaveLength(0); // voicemail NEVER answered
    expect(calls.bridges).toHaveLength(1);
    expect(calls.callEnds.some((e) => e.reason === "answered")).toBe(true);
    // #265: the call_end now RENDERS on web (a Web Push showing nothing costs
    // the subscription its userVisibleOnly budget), so it must not reach the
    // person who just answered — their ring is already gone and a card telling
    // them how their own call went is noise.
    const answered = calls.callEnds.find((e) => e.reason === "answered");
    expect(answered?.userIds).not.toContain("u1");
  });

  it("counterfactual: nobody answers → the t+45 ALARM (and only the alarm) starts voicemail", async () => {
    const { instance, calls, store } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    // No leg death, no answer. Advance past the ring window and fire the alarm.
    vi.setSystemTime(new Date(Date.now() + 46_000));
    await instance.alarm();
    const snap = await snapshot(instance);
    expect(snap?.state).toBe("voicemail_greeting");
    expect(calls.answersVm).toHaveLength(1);
    void store;
  });
});

describe("#309 a greeting in the owner's own voice", () => {
  /** Nobody answers, so the alarm sends the call to voicemail. */
  async function toVoicemail(config: Parameters<typeof makeDO>[0]) {
    const made = makeDO(config);
    await made.instance.onTelnyxEvent(initiatedEvent("e1"));
    // #617: the ACK returns at the persist now, so the ring cascade this test
    // depends on has to be awaited explicitly before the clock is moved.
    await made.instance.whenIdle();
    vi.setSystemTime(new Date(Date.now() + 46_000));
    await made.instance.alarm();
    return made;
  }

  it("VR-1: a workspace with no recording still gets the TTS greeting", async () => {
    // The zero-setup default, and the state of every workspace on the day this
    // ships. #309 is an addition, not a replacement.
    const { calls } = await toVoicemail({ initiated: ctx() });
    expect(calls.playbacks).toHaveLength(0);
    expect(calls.speaks).toHaveLength(1);
  });

  it("VR-2: a selected recording plays instead of the robot", async () => {
    const { calls } = await toVoicemail({
      initiated: ctx(),
      greetingAudioUrl: () => "https://signed.example/greeting.m4a",
    });
    expect(calls.playbacks).toHaveLength(1);
    expect(calls.playbacks[0].audioUrl).toBe("https://signed.example/greeting.m4a");
    // And the robot did NOT also speak. Two greetings in a row is worse than
    // either one alone.
    expect(calls.speaks).toHaveLength(0);
  });

  it("VR-3: an unplayable recording falls back to TTS, never to silence", async () => {
    // THE ONE THAT MATTERS. #309: "a caller hearing nothing is worse than a
    // caller hearing a robot." The recording is gone, the signature expired,
    // or Telnyx will not fetch the format — the caller still hears something.
    const { calls } = await toVoicemail({
      initiated: ctx(),
      greetingAudioUrl: () => "https://signed.example/gone.m4a",
      playbackResult: () => false,
    });
    expect(calls.playbacks).toHaveLength(1);
    expect(calls.speaks).toHaveLength(1);
  });

  it("VR-4: a played greeting ends the greeting state, exactly as a spoken one does", async () => {
    // call.playback.ended, not call.speak.ended. Mapping only the speak event
    // would leave every caller who heard a recorded greeting listening to
    // silence until they hung up, with no voicemail written — the failure this
    // feature exists to prevent, reintroduced by the feature itself.
    const { instance } = await toVoicemail({
      initiated: ctx(),
      greetingAudioUrl: () => "https://signed.example/greeting.m4a",
    });
    expect((await snapshot(instance))?.state).toBe("voicemail_greeting");

    await instance.onTelnyxEvent(vmiEvent("call.playback.ended"));
    await instance.whenIdle();
    expect((await snapshot(instance))?.state).toBe("voicemail_recording");
  });

  it("ignores a playback completion while the spoken fallback is active", async () => {
    const { instance, calls } = await toVoicemail({
      initiated: ctx(),
      greetingAudioUrl: () => "https://signed.example/gone.m4a",
      playbackResult: () => false,
    });

    await instance.onTelnyxEvent(vmiEvent("call.playback.ended"));
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "voicemail_greeting" });
    expect(calls.recordStarts).toEqual([]);

    await instance.onTelnyxEvent(vmiEvent("call.speak.ended"));
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "voicemail_recording" });
    expect(calls.recordStarts).toEqual(["cust-ccid"]);
  });

  it("starts recording when Telnyx refuses the spoken greeting", async () => {
    const { instance, calls } = await toVoicemail({ initiated: ctx(), speakResult: () => false });

    await expect(snapshot(instance)).resolves.toMatchObject({ state: "voicemail_recording" });
    expect(calls.recordStarts).toEqual(["cust-ccid"]);
  });

  it("starts recording after a missing greeting completion and ends a stalled recording", async () => {
    const { instance, calls } = await toVoicemail({ initiated: ctx() });
    vi.setSystemTime(new Date(Date.now() + 74_000));
    await instance.alarm();
    expect(calls.recordStarts).toEqual([]);

    vi.setSystemTime(new Date(Date.now() + 1000));
    await instance.alarm();
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "voicemail_recording" });
    expect(calls.recordStarts).toEqual(["cust-ccid"]);

    vi.setSystemTime(new Date(Date.now() + 150_000));
    await instance.alarm();
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "ended_missed" });
    expect(calls.hangups).toContain("cust-ccid");

    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await instance.whenIdle();
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "ended_voicemail" });
    expect(calls.voicemailPipelines).toBe(1);
  });
});

describe("Founder sequence 2 — KILLED APP (ringback held → push wake → ring-me → answer)", () => {
  it("engine leg fails fast → stays ringing on the push avenue → ring-me dials → answered", async () => {
    // The engine dial fails fast (unregistered SIP) but a push channel exists.
    let firstDial = true;
    const { instance, calls } = makeDO({
      initiated: ctx(),
      dialResult: () => {
        if (firstDial) {
          firstDial = false;
          return { failure: "known-dead" };
        }
        return { ccid: "ringme-cc" };
      },
      pushAudience: ["u1"],
    });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    // The engine leg died on dial → T3 ladder holds ringback (push avenue u1).
    let snap = await snapshot(instance);
    expect(snap?.state).toBe("ringing");
    expect(calls.answersVm).toHaveLength(0); // NO early voicemail

    // Woken client rings itself on the FIRST ring-me (asserted, no local leg).
    const reply = await instance.ringMe({ sessionId: SESSION, userId: "u1", sipUsername: "s1", noLocalLeg: true });
    expect(reply.rang).toBe(true);

    // The fresh leg (ringme-cc) answers.
    await instance.onTelnyxEvent(memberAnsweredEvent("e3", "ringme-cc"));
    await instance.whenIdle();
    snap = await snapshot(instance);
    expect(snap?.state).toBe("answered");
  });
});

describe("Founder sequence 3 — BACKGROUND (ring-me coexists with a live engine leg, cancels nothing)", () => {
  it("ring-me while the engine leg is LIVE dials a second leg and cancels NOTHING", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    const dialsAfterStart = calls.dials.length;
    const hangupsAfterStart = calls.hangups.length;

    // The frozen-socket client wakes and rings itself, asserting no LOCAL leg —
    // the engine leg is still live (possibly presenting on another device).
    const reply = await instance.ringMe({ sessionId: SESSION, userId: "u1", sipUsername: "s1", noLocalLeg: true });
    expect(reply.rang).toBe(true);
    expect(calls.dials).toHaveLength(dialsAfterStart + 1); // a SECOND leg coexists
    expect(calls.hangups).toHaveLength(hangupsAfterStart); // ring-me canceled NOTHING

    const snap = await snapshot(instance);
    const liveLegs = (snap?.legs ?? []).filter((l) => l.status === "ringing" || l.status === "dialing");
    expect(liveLegs.length).toBeGreaterThanOrEqual(1);
  });

  it("an UNASSERTED ring-me (pre-v3) with a live leg is a NO-OP (kills the push-chase)", async () => {
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    const dialsBefore = calls.dials.length;
    const reply = await instance.ringMe({ sessionId: SESSION, userId: "u1", sipUsername: "s1", noLocalLeg: false });
    expect(reply).toMatchObject({ rang: false, reason: "live_leg" });
    expect(calls.dials).toHaveLength(dialsBefore); // no dial
    expect(calls.hangups).toHaveLength(0); // and no cancel
  });
});

describe("Transfer wake", () => {
  it("reserves one wake for the target and ignores the replaced leg after eviction", async () => {
    const { instance, calls, store } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("wake-init"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(memberAnsweredEvent("wake-owner", "cc0"));
    await instance.whenIdle();

    const transferId = crypto.randomUUID();
    const targetUserId = "u2";
    const firstLeg = { transferId, targetUserId, memberCcid: "transfer-first" };
    const wake = { transferId, userId: targetUserId };
    await expect(instance.registerIntent({
      sessionId: SESSION, kind: "transfer", targetUserId, transferId, senderUserId: "u1",
    })).resolves.toMatchObject({ state: "answered", registered: true });
    await instance.bindTransferLeg(firstLeg);
    await expect(instance.reserveTransferWake({ ...wake, userId: "u3" })).resolves.toMatchObject({
      reason: "not_ringing",
    });
    await expect(instance.reserveTransferWake(wake)).resolves.toMatchObject({ reason: "recent_leg" });
    await expect(
      instance.endTransferAttempt({ ...wake, memberCcid: firstLeg.memberCcid, waitForWake: true }),
    ).resolves.toBe("waiting");
    expect(calls.bridges).toHaveLength(1);

    const revived = reviveDO(store, { initiated: ctx() });
    const reserved = await revived.instance.reserveTransferWake(wake);
    expect(reserved).toMatchObject({ state: "answered", senderUserId: "u1" });
    if (!("wakeId" in reserved)) throw new Error("Transfer wake was refused");
    await expect(revived.instance.reserveTransferWake(wake)).resolves.toMatchObject({ reason: "live_leg" });
    await expect(
      revived.instance.endTransferAttempt({ ...wake, memberCcid: firstLeg.memberCcid, waitForWake: false }),
    ).resolves.toBe("stale");
    await expect(revived.instance.completeTransfer(firstLeg)).resolves.toBe(false);
    const secondLeg = { ...firstLeg, wakeId: reserved.wakeId, memberCcid: "transfer-wake" };
    await revived.instance.bindTransferLeg(secondLeg);
    await expect(revived.instance.completeTransfer(secondLeg)).resolves.toBe(true);
    expect(revived.calls.bridges).toEqual([{ member: "transfer-wake", inbound: "cust-ccid" }]);
  });
});

// ---- #211 outbound (oc) sessions -------------------------------------------

describe("CallSessionDO — outbound (oc) sessions (#211)", () => {
  it("T-O1: a 4-part oc call.initiated mints a 'dialing' outbound machine, owner from mint", async () => {
    const { instance, calls, store } = makeDO({ outboundInitiated: ocCtx() });
    const stamp = await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    expect(stamp).toBe(true);
    // Owner is mirrored from mint; state 'dialing'.
    const snap = await instance.snapshot(OUTBOUND_S);
    expect(snap?.state).toBe("dialing");
    expect(snap?.direction).toBe("outbound");
    expect(snap?.answered_by_user_id).toBe("placer-1");
    // #213: the mint dials the PLACER (op) leg to their SIP credential; the
    // janitor is armed but no ring alarm.
    expect(calls.dials).toHaveLength(1);
    expect(calls.dials[0]).toMatchObject({
      sipTarget: "sip:placer-sip@sip.telnyx.com",
      sessionId: OUTBOUND_S,
    });
    expect(store.getAlarmAt()).not.toBeNull();
    const mirrored = calls.mirrors.find((m) => m.state === "dialing");
    expect(mirrored).toMatchObject({ state: "dialing", answered_by_user_id: "placer-1" });
  });

  it("T-O1 reject: a rejected context hangs up the leg and mints NOTHING", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: "reject" });
    const stamp = await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    expect(stamp).toBe(true);
    // The unauthorized leg is hung up; no machine minted.
    expect(calls.hangups).toContain("oc-ccid");
    const snap = await instance.snapshot(OUTBOUND_S);
    expect(snap).toBeNull();
  });

  it("T-O2: oc call.answered moves 'dialing' → 'answered' and mirrors answered_at", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx() });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(ocEvent("e2", "call.answered"));
    await instance.whenIdle();
    const snap = await instance.snapshot(OUTBOUND_S);
    expect(snap?.state).toBe("answered");
    expect(snap?.answered_at).not.toBeNull();
    expect(calls.mirrors.some((m) => m.state === "answered" && m.answered_at)).toBe(true);
  });

  it("T-O3 answered: hangup → ended_answered; terminal-merge carries S + the answered-at anchor (M1)", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx() });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(ocEvent("e2", "call.answered"));
    await instance.whenIdle();
    const answeredSnap = await instance.snapshot(OUTBOUND_S);
    const answeredAt = answeredSnap?.answered_at;
    await instance.onTelnyxEvent(
      ocEvent("e3", "call.hangup", {
        hangup_cause: "normal_clearing",
        start_time: "2026-07-17T12:00:00.000Z",
        end_time: "2026-07-17T12:05:00.000Z",
      }),
    );
    await instance.whenIdle();
    const snap = await instance.snapshot(OUTBOUND_S);
    expect(snap?.state).toBe("ended_answered");
    // The EVENT-mode merge ran (meters Stripe), keyed on S with the answered-at
    // anchor — NOT Telnyx's T, and mirror-independent.
    expect(calls.terminalMerges).toContain("event");
    const opts = calls.terminalMergeEventOpts.at(-1);
    expect(opts?.outboundSessionId).toBe(OUTBOUND_S);
    expect(opts?.outboundAnsweredAtIso).toBe(answeredAt);
  });

  it("T-O3 from dialing (never answered) → ended_missed, no answered-at anchor", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx() });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(
      ocEvent("e2", "call.hangup", { hangup_cause: "originator_cancel" }),
    );
    await instance.whenIdle();
    const snap = await instance.snapshot(OUTBOUND_S);
    expect(snap?.state).toBe("ended_missed");
    const opts = calls.terminalMergeEventOpts.at(-1);
    expect(opts?.outboundSessionId).toBe(OUTBOUND_S);
    expect(opts?.outboundAnsweredAtIso).toBeNull();
  });

  it("adoption: an empty DO adopts an outbound ANSWERED row as 'answered' (no ringDeadline, D15)", async () => {
    const { instance } = makeDO({
      outboundInitiated: ocCtx(),
      adoptionRow: outboundRow({ answeredAt: "2026-07-17T12:00:00.000Z" }),
    });
    // First event on an empty DO is a hangup — adopts the outbound row, then T-O3.
    const stamp = await instance.onTelnyxEvent(
      ocEvent("h1", "call.hangup", {
        hangup_cause: "normal_clearing",
        start_time: "2026-07-17T12:00:00.000Z",
        end_time: "2026-07-17T12:03:00.000Z",
      }),
    );
    await instance.whenIdle();
    expect(stamp).toBe(true);
    const snap = await instance.snapshot(OUTBOUND_S);
    // Adopted as 'answered' (answered_at present) then hung up → ended_answered.
    expect(snap?.state).toBe("ended_answered");
  });

  it("part-4 != S: loadOutboundInitiatedContext rejecting mints nothing (S1/M3 self-DoS bound)", async () => {
    // The runtime is the authority; a 'reject' here models a forged part-4 that
    // did not equal the nonce-bound S. The shell hangs up and never mints.
    const { instance, calls } = makeDO({ outboundInitiated: "reject" });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await expect(instance.snapshot(OUTBOUND_S)).resolves.toBeNull();
    expect(calls.mirrors).toHaveLength(0); // no state ever mirrored
    expect(calls.hangups).toContain("oc-ccid");
  });

  // ---- #213: the placer (op) leg on the DO ---------------------------------

  it.each([
    { ringbackBridgeResult: "ok", bridgeCount: 1 },
    { ringbackBridgeResult: "retry-after-answer", bridgeCount: 2 },
  ] as const)("uses $bridgeCount bridge command(s) when the initial result is $ringbackBridgeResult", async ({ ringbackBridgeResult, bridgeCount }) => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx(), ringbackBridgeResult });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(opEvent("e2", "call.answered"));
    await instance.whenIdle();
    expect(calls.bridges).toEqual([{ member: "cc0", inbound: "oc-ccid" }]);
    expect((await instance.snapshot(OUTBOUND_S))?.state).toBe("dialing");
    await instance.onTelnyxEvent(ocEvent("e3", "call.answered"));
    await instance.whenIdle();
    expect((await instance.snapshot(OUTBOUND_S))?.state).toBe("answered");
    expect(calls.bridges).toHaveLength(bridgeCount);
  });

  it("op call.initiated is a no-op — never misrouted to the inbound loadInitiatedContext", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx() });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    const dialsBefore = calls.dials.length;
    const stamp = await instance.onTelnyxEvent(opEvent("e2", "call.initiated"));
    await instance.whenIdle();
    expect(stamp).toBe(true);
    // No inbound mint, no extra dial — the DO already dialed the op leg.
    expect(calls.dials).toHaveLength(dialsBefore);
    expect((await instance.snapshot(OUTBOUND_S))?.direction).toBe("outbound");
  });

  /**
   * #581 — the dial-target gate covers EVERY tag family, not just `brm`.
   *
   * The softphone writes its own `client_state`, so a member holding a WebRTC
   * token picks the tag. The gate used to sit inside the `memberState` branch,
   * which covered one family of four; the other three walked past it. These pin
   * both halves — the forged legs are hung up, and the legitimate ones are not.
   */
  it("a forged op tag dialing a PSTN number is hung up, not silently dropped", async () => {
    // `op` returned null at the top of the handler with no Telnyx command at all,
    // so this leg stayed UP: a live billable channel with no `calls` row, which
    // means no cap, no meter, and neither arm of the runaway sweeper can see it.
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent({
      data: {
        id: "forged-op",
        event_type: "call.initiated",
        payload: {
          call_control_id: "attacker-ccid",
          call_session_id: "telnyx-T-forged",
          direction: "outgoing",
          // A PSTN number, not a credential URI — so it cannot be a leg we dialed.
          to: "+15551239999",
          from: "+19995000",
          client_state: buildOutboundPlacerState(OUTBOUND_S, "attacker"),
        } as never,
      },
    });
    await instance.whenIdle();
    expect(calls.hangups).toContain("attacker-ccid");
  });

  it("refuses a call to a number its workspace gave up, instead of letting it ring", async () => {
    const { instance, calls } = makeDO({ initiated: "given-up" });
    await instance.onTelnyxEvent(initiatedEvent("to-a-kept-number"));
    await instance.whenIdle();
    expect(calls.hangups).toEqual(["reject:cust-ccid"]);
    expect(calls.dials).toHaveLength(0);
  });

  it("a bri tag on an OUTGOING leg is hung up and never reaches the inbound mint", async () => {
    // This is the cross-tenant half. `bri`/`vmi` matched neither disjunct of the
    // old drop condition (not `memberState`, and the second required
    // `direction === "incoming"`), so the leg fell through to the INBOUND path and
    // would mint a real `calls` row against whatever number the tag named — on
    // somebody else's workspace, occupying their line and ringing their crew.
    //
    // `initiated: ctx()` is configured to MINT, so "no machine exists" is what
    // proves the inbound path was never taken.
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent({
      data: {
        id: "forged-bri",
        event_type: "call.initiated",
        payload: {
          call_control_id: "bri-ccid",
          call_session_id: SESSION,
          direction: "outgoing",
          to: "+15551239999",
          from: "+19995000",
          client_state: buildVoicemailState("+15551000"),
        } as never,
      },
    });
    await instance.whenIdle();
    expect(calls.hangups).toContain("bri-ccid");
    expect(calls.dials).toHaveLength(0);
    await expect(snapshot(instance)).resolves.toBeNull();
  });

  it("a genuine INBOUND customer leg still mints, gate or no gate", async () => {
    // The regression that would matter most: `requiresUnauthorizedHangup` returns
    // false for `direction: "incoming"`, so the product's ordinary path is
    // untouched. (The legitimate `op` leg is covered by the no-op test above —
    // its `to` is a credential URI, so the gate does not see it either.)
    const { instance, calls } = makeDO({ initiated: ctx() });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();
    expect(calls.hangups).not.toContain("cust-ccid");
    expect((await snapshot(instance))?.state).toBe("ringing");
  });

  it("T-O5: the placer hanging up after answer tears the call down (customer hung up)", async () => {
    const { instance, calls } = makeDO({ outboundInitiated: ocCtx() });
    await instance.onTelnyxEvent(ocEvent("e1", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(opEvent("e2", "call.answered"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(ocEvent("e3", "call.answered"));
    await instance.whenIdle(); // customer picks up → answered
    expect((await instance.snapshot(OUTBOUND_S))?.state).toBe("answered");
    await instance.onTelnyxEvent(opEvent("e4", "call.hangup"));
    await instance.whenIdle(); // placer ends the call
    // Owner (the placer) dropped with no intent → teardown hangs up the customer.
    expect(calls.hangups).toContain("oc-ccid");
  });

  it("settles an answered outbound call once when the customer hangup follows the placer", async () => {
    const { instance, calls } = makeDO({
      outboundInitiated: ocCtx(),
      hangupResult: (ccid) => (ccid === "oc-ccid" ? "dead" : "ok"),
    });
    await instance.onTelnyxEvent(ocEvent("started", "call.initiated"));
    await instance.whenIdle();
    await instance.onTelnyxEvent(opEvent("placer-answer", "call.answered"));
    await instance.onTelnyxEvent(ocEvent("customer-answer", "call.answered"));
    await instance.whenIdle();
    const answered = await instance.snapshot(OUTBOUND_S);
    expect(answered?.answered_at).toEqual(expect.any(String));

    await instance.onTelnyxEvent(opEvent("placer-hangup", "call.hangup"));
    await instance.whenIdle();
    expect((await instance.snapshot(OUTBOUND_S))?.state).toBe("ended_answered");
    expect(calls.terminalMerges).toEqual(["synthetic:answered"]);

    await instance.onTelnyxEvent(ocEvent("other-leg", "call.hangup", { call_control_id: "other-ccid" }));
    await instance.whenIdle();
    expect(calls.terminalMerges).toEqual(["synthetic:answered"]);

    const customerHangup = ocEvent("customer-hangup", "call.hangup");
    await instance.onTelnyxEvent(customerHangup);
    await instance.onTelnyxEvent(customerHangup);
    await instance.onTelnyxEvent(ocEvent("repeated-hangup", "call.hangup"));
    await instance.whenIdle();
    expect(calls.terminalMerges).toEqual(["synthetic:answered", "event"]);
    expect(calls.terminalMergeEventOpts).toEqual([{
      outboundSessionId: OUTBOUND_S,
      outboundAnsweredAtIso: answered?.answered_at,
    }]);
  });
});

/**
 * #251 / CALLS-V3 §4 T1d — the ring fan-out is bounded-parallel, not serial.
 *
 * ## Why this block exists
 *
 * The spec has mandated batches of ~6 since it was written, named the failure
 * of not doing it ("a 24-target serial loop at ~300-800ms/POST holds the single
 * FIFO 10-20s"), and exported DIAL_BATCH_SIZE for it. The implementation dialled
 * one target at a time anyway, and `DIAL_BATCH_SIZE` had zero consumers in the
 * whole repository.
 *
 * Nothing caught it for the same reason it is worth writing these down: every
 * existing case in this file dials ONE target, and two at the most. A serial
 * loop and a batched one are identical at n=1. The defect was invisible not
 * because the tests were weak about dialling, but because they were never asked
 * a question that has a different answer under load — which is the whole of
 * what #251 is about.
 */
describe("#251 the ring fan-out is bounded-parallel (§4 T1d)", () => {
  /** A crew of `n`, which is what a growing shop actually looks like. */
  function crew(n: number) {
    return Array.from({ length: n }, (_, i) => ({
      userId: `u${i}`,
      sipUsername: `s${i}`,
    }));
  }

  /**
   * A dial that takes real time and records how many were open at once.
   *
   * The peak is the whole measurement: a serial loop can only ever reach 1,
   * however large the crew, and the mandate is a peak bounded by the batch
   * size. Each dial resolves itself on a timer rather than waiting to be
   * released by the test — a fan-out the test has to hand-feed is a fan-out
   * whose scheduling the test has quietly taken over.
   */
  function tracker() {
    let inFlight = 0;
    let peak = 0;
    return {
      get peak() {
        return peak;
      },
      dialResult: () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        // MICROTASKS, not a timer: this suite runs on fake timers, so a
        // setTimeout inside a dial would never fire and the fan-out would
        // simply hang. Yielding the microtask queue is enough — every dial in
        // a batch is started before any of them resumes, which is exactly the
        // overlap being measured.
        return (async () => {
          for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
          inFlight -= 1;
          return { ccid: `cc${peak}-${inFlight}` };
        })();
      },
    };
  }

  it("dials a crew of twelve in overlapping batches, not one at a time", async () => {
    // THE REGRESSION THIS BLOCK WAS WRITTEN FOR. A 50-tech shop on the default
    // ring_strategy "all" reached the worst case of this on every inbound call:
    // twenty-four dials, one at a time, on the single thread that also has to
    // serve the answer of whoever picks up.
    const track = tracker();
    const { instance, calls } = makeDO({
      initiated: ctx({ dialTargets: crew(12) }),
      dialResult: track.dialResult,
    });

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    expect(calls.dials).toHaveLength(12);
    // Serial is 1. Anything above it is overlap.
    expect(track.peak).toBeGreaterThan(1);
    expect(track.peak).toBeLessThanOrEqual(DIAL_BATCH_SIZE);
  });

  it("never opens more than the batch size at once", async () => {
    // The other half of "bounded". Twenty-four simultaneous POSTs to one vendor
    // is how an account rate limit gets hit — and this subsystem reads a 4xx as
    // "that phone is dead", so an unbounded burst would convert our own
    // impatience into technicians marked unreachable.
    const track = tracker();
    const { instance, calls } = makeDO({
      initiated: ctx({ dialTargets: crew(24) }),
      dialResult: track.dialResult,
    });

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    expect(calls.dials).toHaveLength(24);
    expect(track.peak).toBeLessThanOrEqual(DIAL_BATCH_SIZE);
  });

  it("keeps the outcomes in leg order", async () => {
    // The dial-outcome events are replayed from the journal, so their order is
    // part of a durable record rather than a detail. Promise.all preserves
    // input order; a race-to-finish rewrite would not.
    const { instance, calls } = makeDO({ initiated: ctx({ dialTargets: crew(9) }) });
    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    // Asserted as an ORDER over whatever the runtime builds, not as a literal
    // SIP format this test does not own — the point is that leg 0 is recorded
    // before leg 8, which a race-to-finish rewrite would break.
    expect(calls.dials).toHaveLength(9);
    for (const [index, dial] of calls.dials.entries()) {
      expect(dial.sipTarget).toContain(`s${index}`);
    }
  });

  it("does not lose a whole batch when one leg throws", async () => {
    // Serial, a throw ended one leg. Inside a Promise.all it would reject the
    // batch and lose the outcomes of legs that dialled fine — technicians whose
    // phones rang with no record that they did.
    let n = 0;
    const { instance, calls } = makeDO(
      {
        initiated: ctx({ dialTargets: crew(6) }),
        dialResult: () => {
          n += 1;
          if (n === 3) throw new Error("vendor blew up mid-batch");
          return { ccid: `cc${n}` };
        },
      },
    );

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    await instance.whenIdle();

    // Five reached the vendor and were recorded; the sixth is the thrower.
    expect(calls.dials).toHaveLength(5);
  });
});

/**
 * #617 — the webhook ACK is owed at the atomic persist, not at the end of the
 * effect cascade.
 *
 * §17 has required this since it was written, and this file's own header said
 * the promise resolved "at the step-1 atomic persist". It did not: it awaited
 * `drain`, which is dials to a vendor, a push fan-out and a mirror write.
 *
 * The guard that was supposed to pin it (§17.3, "snapshot rides the FIFO")
 * asserted that a concurrently-admitted snapshot observes the COMPLETED
 * transition — which the wrong behaviour also satisfies, because waiting for
 * everything is a superset of waiting for the persist. A test that passes under
 * both readings is worse than no test: it is counted as coverage.
 *
 * These fail if the cascade is re-awaited.
 */
describe("#617 the ACK does not wait for the cascade", () => {
  it("resolves before the effects have run", async () => {
    // A dial that never settles stands in for the real cost: a vendor
    // round-trip per ring target, on the thread that also has to serve this
    // call's next event.
    let released!: () => void;
    const hung = new Promise<void>((resolve) => {
      released = resolve;
    });
    const { instance, calls } = makeDO({
      initiated: ctx(),
      dialResult: async () => {
        await hung;
        return { ccid: "cc-late" };
      },
    });

    // THE ASSERTION. This await would never return under the old behaviour —
    // the dial is still open — so the test would time out rather than fail,
    // which is its own kind of proof.
    await expect(instance.onTelnyxEvent(initiatedEvent("e1"))).resolves.toBe(true);
    expect(calls.mirrors).toHaveLength(0);

    released();
    await instance.whenIdle();
    // And the cascade still completes, on the FIFO slot it kept.
    expect(calls.mirrors.length).toBeGreaterThan(0);
  });

  it("commits the journal before it acks, so nothing acked is lost", async () => {
    // The safety argument in one line. The ACK is only honest because the event
    // is already durable and the resume alarm is already armed when it fires —
    // the order matters more than the speed.
    let released!: () => void;
    const hung = new Promise<void>((resolve) => {
      released = resolve;
    });
    const { instance, store } = makeDO({
      initiated: ctx(),
      dialResult: async () => {
        await hung;
        return { ccid: "cc-late" };
      },
    });

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    expect(store.map.has("journal")).toBe(true);
    expect(store.getAlarmAt()).not.toBeNull();

    released();
    await instance.whenIdle();
  });

  it("still serializes: the next event waits for the last cascade", async () => {
    // The half that must NOT change. Two cascades for one call interleaving
    // would end the single-threading the whole design rests on — the ACK was
    // never what provided that, the FIFO was, and the FIFO still does.
    const order: string[] = [];
    let released!: () => void;
    const hung = new Promise<void>((resolve) => {
      released = resolve;
    });
    const { instance } = makeDO({
      initiated: ctx(),
      dialResult: async () => {
        order.push("dial-start");
        await hung;
        order.push("dial-end");
        return { ccid: "cc-late" };
      },
    });

    await instance.onTelnyxEvent(initiatedEvent("e1"));
    // Queued while the first cascade is still open.
    const admitSecond = async () => {
      await instance.onTelnyxEvent(initiatedEvent("e2"));
      order.push("second-admitted");
    };
    const second = admitSecond();

    released();
    await second;
    await instance.whenIdle();

    // The second event was not admitted until the first cascade finished.
    expect(order.indexOf("second-admitted")).toBeGreaterThan(
      order.indexOf("dial-end"),
    );
  });
});

describe("a saved voicemail is stored beside the FIFO, not in it", () => {
  /** Ring out to voicemail and record: the state a saved recording arrives in. */
  async function toRecording(config: FakeConfig) {
    const made = makeDO(config);
    await made.instance.onTelnyxEvent(initiatedEvent("e1"));
    await made.instance.whenIdle();
    vi.setSystemTime(new Date(Date.now() + 46_000));
    await made.instance.alarm();
    await made.instance.onTelnyxEvent(vmiEvent("call.speak.ended"));
    await made.instance.whenIdle();
    expect((await snapshot(made.instance))?.state).toBe("voicemail_recording");
    return made;
  }

  function held() {
    let release!: () => void;
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { until, release };
  }

  it("stores a later recording and answers snapshots when a terminal merge keeps failing", async () => {
    const { instance, calls, store } = await toRecording({
      initiated: ctx(),
      terminalMergeEvent: () => {
        throw new Error("terminal database unavailable");
      },
    });

    await instance.onTelnyxEvent(inboundHangupEvent("hangup", "vmi"));
    await instance.whenIdle();
    expect(store.map.has("terminalMerges")).toBe(true);
    expect(store.map.has("journal")).toBe(false);
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "ended_missed" });

    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await instance.whenIdle();
    expect(calls.voicemailPipelines).toBe(1);
    await expect(snapshot(instance)).resolves.toMatchObject({ state: "ended_voicemail" });

    for (let retry = 0; retry < 9; retry += 1) {
      vi.setSystemTime(new Date(Date.now() + 31_000));
      await instance.alarm();
      await instance.whenIdle();
    }
    expect(calls.terminalMerges.filter((mode) => mode === "event")).toHaveLength(10);
    expect(calls.errorCount).toBe(1);
    expect(store.map.has("terminalMerges")).toBe(false);
  });

  it("a hang-up is acked while the voicemail is still being stored", async () => {
    // Storing reads the audio with two models, which took up to 13s on the rig.
    // Run inside the FIFO, this ACK would wait for all of it, so the test would
    // time out rather than fail.
    const store = held();
    const { instance, calls } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => store.until,
    });

    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await expect(instance.onTelnyxEvent(inboundHangupEvent("h1", "vmi"))).resolves.toBe(true);
    expect(calls.voicemailPipelines).toBe(1);
    expect((await snapshot(instance))?.state).toBe("ended_voicemail");

    store.release();
    await instance.whenIdle();
    expect(calls.voicemailPipelines).toBe(1);
  });

  it("the job is saved before the cascade moves on, and cleared once it is stored", async () => {
    const store = held();
    const { instance, store: storage } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => store.until,
    });

    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await snapshot(instance);
    expect(storage.map.has("voicemail")).toBe(true);
    expect(storage.map.has("journal")).toBe(false);

    store.release();
    await instance.whenIdle();
    expect(storage.map.has("voicemail")).toBe(false);
  });

  it("a run that died with its isolate is run again by its alarm", async () => {
    const { instance, store } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => new Promise<void>(() => {}),
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await snapshot(instance);

    const revived = reviveDO(store, { initiated: ctx() });
    vi.setSystemTime(new Date(Date.now() + 31_000));
    await revived.instance.alarm();
    await revived.instance.whenIdle();

    expect(revived.calls.voicemailPipelines).toBe(1);
    expect(store.map.has("voicemail")).toBe(false);
  });

  it("an alarm during a run that is still going does not start a second", async () => {
    // Two runs would buy the same transcript twice.
    const store = held();
    const { instance, calls, store: storage } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => store.until,
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await snapshot(instance);

    vi.setSystemTime(new Date(Date.now() + 31_000));
    await instance.alarm();
    expect(calls.voicemailPipelines).toBe(1);

    store.release();
    await instance.whenIdle();
    expect(calls.voicemailPipelines).toBe(1);
    expect(storage.map.has("voicemail")).toBe(false);
  });

  it("a failed run is retried until it is stored", async () => {
    let attempts = 0;
    const { instance, calls, store } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => {
        attempts += 1;
        if (attempts <= 2) throw new Error("voicemail store failed: timeout");
      },
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await instance.whenIdle();
    expect(store.map.has("voicemail")).toBe(true);

    for (let tick = 0; tick < 2; tick += 1) {
      vi.setSystemTime(new Date(Date.now() + 31_000));
      await instance.alarm();
      await instance.whenIdle();
    }

    expect(calls.voicemailPipelines).toBe(3);
    expect(store.map.has("voicemail")).toBe(false);
    expect(calls.warnings.filter((w) => w.includes("voicemail attempt"))).toHaveLength(2);
    expect(calls.errorCount).toBe(0);
  });

  it("hands a run that keeps failing to the hourly sweep after ten tries", async () => {
    const { instance, calls, store } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => {
        throw new Error("voicemail store failed: bucket missing");
      },
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await instance.whenIdle();

    for (let tick = 0; tick < 12 && store.map.has("voicemail"); tick += 1) {
      vi.setSystemTime(new Date(Date.now() + 31_000));
      await instance.alarm();
      await instance.whenIdle();
    }

    expect(calls.voicemailPipelines).toBe(10);
    expect(calls.deferredVoicemailRecordings).toBe(1);
    expect(store.map.has("voicemail")).toBe(false);
    expect(calls.errorCount).toBe(0);
  });

  it("keeps its job when the recovery handoff fails", async () => {
    let handoffs = 0;
    const { instance, calls, store } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => {
        throw new Error("voicemail store failed");
      },
      deferVoicemailRecording: () => {
        handoffs += 1;
        if (handoffs === 1) throw new Error("database unavailable");
      },
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await instance.whenIdle();

    for (let tick = 0; tick < 9; tick += 1) {
      vi.setSystemTime(new Date(Date.now() + 31_000));
      await instance.alarm();
      await instance.whenIdle();
    }
    expect(calls.deferredVoicemailRecordings).toBe(1);
    expect(store.map.has("voicemail")).toBe(true);

    vi.setSystemTime(new Date(Date.now() + 31_000));
    await instance.alarm();
    await instance.whenIdle();
    expect(calls.deferredVoicemailRecordings).toBe(2);
    expect(store.map.has("voicemail")).toBe(false);
  });

  it("a run that settles after the purge leaves storage empty", async () => {
    const store = held();
    const { instance, store: storage } = await toRecording({
      initiated: ctx(),
      voicemailPipeline: () => store.until,
    });
    await instance.onTelnyxEvent(vmiEvent("call.recording.saved"));
    await snapshot(instance);

    vi.setSystemTime(new Date(Date.now() + 16 * 60_000));
    await instance.alarm();
    store.release();
    await instance.whenIdle();

    expect([...storage.map.keys()]).toEqual([]);
  });
});
