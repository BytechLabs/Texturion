import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ConversationEvent } from "@/lib/api/types";
import { eventSentence } from "@/components/thread/system-line";
import * as tradeScriptModule from "../trades/scripts";
import { callSentence, TradeThread } from "../trades/trade-thread";
import type { TradeCallBeat, TradeScript } from "../trades/scripts";
import { threadDemoEn } from "@/i18n/marketing/thread-demo";

vi.mock("@/components/calls/voicemail-player", () => ({
  VoicemailPlayer: () => null,
}));

// next/font/local needs the Next build plugin; in vitest we only need the
// stable variable/class contract (AppSurface mounts --font-golos).
vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-golos-mock", className: "font-golos-mock" }),
}));



/* -------------------------------------------------------------------------- */
/* Collect every script the site ships, from the modules themselves.           */
/* -------------------------------------------------------------------------- */

function scriptsIn(mod: Record<string, unknown>): [string, TradeScript][] {
  return Object.entries(mod).filter(
    (entry): entry is [string, TradeScript] =>
      typeof entry[1] === "object" &&
      entry[1] !== null &&
      Array.isArray((entry[1] as { beats?: unknown }).beats),
  );
}

const TRADE_SCRIPTS = scriptsIn(tradeScriptModule);

function callsIn(script: TradeScript): TradeCallBeat[] {
  return script.beats.filter((b): b is TradeCallBeat => b.kind === "call");
}

/** The conversation event the product would have written for this beat. */
function eventFor(beat: TradeCallBeat): ConversationEvent {
  const payload: Record<string, unknown> = { direction: beat.direction };
  if (beat.voicemail) {
    payload.kind = "voicemail";
    payload.voicemail_seconds = beat.voicemail.seconds;
  } else {
    payload.outcome = beat.outcome;
    payload.forward_seconds = beat.seconds ?? 0;
  }
  return {
    id: `e-${beat.id}`,
    conversation_id: "c-1",
    actor_user_id: null,
    type: "call_completed",
    payload,
    created_at: "2026-07-31T15:00:00Z",
  };
}

/* -------------------------------------------------------------------------- */

describe("the demos speak the product's own call language", () => {
  it("every scripted call renders the sentence the app would print", () => {
    const seen: string[] = [];
    for (const [name, script] of TRADE_SCRIPTS) {
      for (const beat of callsIn(script)) {
        const mine = callSentence(beat, threadDemoEn);
        const theirs = eventSentence(eventFor(beat), () => null);
        expect(mine, `${name}/${beat.id} drifted from the product`).toBe(
          theirs,
        );
        seen.push(mine);
      }
    }
    // Guard the guard: if the mapping above ever stops finding calls, the
    // loop passes vacuously. It must have actually compared something.
    expect(seen.length).toBeGreaterThanOrEqual(TRADE_SCRIPTS.length);
  });

  it("the text-back line is the app's missed_call sentence, verbatim", () => {
    expect(threadDemoEn.missedCallTextBack).toBe(
      eventSentence(
        {
          id: "e-1",
          conversation_id: "c-1",
          actor_user_id: null,
          type: "missed_call",
          payload: {},
          created_at: "2026-07-31T15:00:00Z",
        },
        () => null,
      ),
    );
  });
});

describe("every thread demo on the site shows calls, not just texts", () => {
  it("finds the scripts (the enumeration itself still works)", () => {
    expect(TRADE_SCRIPTS.length).toBeGreaterThanOrEqual(6);
  });

  it.each(TRADE_SCRIPTS)("%s depicts at least one call", (_name, script) => {
    expect(callsIn(script).length).toBeGreaterThanOrEqual(1);
  });

  it("the trade pages between them cover the whole calling surface", () => {
    const shapes = new Set(
      TRADE_SCRIPTS.flatMap(([, s]) =>
        callsIn(s).map((b) =>
          [b.direction, b.voicemail ? "voicemail" : b.outcome].join(":"),
        ),
      ),
    );
    // A reader who lands on two trade pages must learn two true things, not
    // the same one twice: the customer reaching us and us reaching them, each
    // both answered and not.
    expect(shapes).toContain("inbound:voicemail");
    expect(shapes).toContain("inbound:missed");
    expect(shapes).toContain("inbound:answered");
    expect(shapes).toContain("outbound:missed");
    expect(shapes).toContain("outbound:answered");
  });

  it("a voicemail always carries its words (#367), never a bare player", () => {
    for (const [name, script] of TRADE_SCRIPTS) {
      for (const beat of callsIn(script)) {
        if (!beat.voicemail) continue;
        expect(
          beat.voicemail.transcript.trim(),
          `${name}/${beat.id} has a player with nothing to read`,
        ).not.toBe("");
        expect(beat.voicemail.seconds).toBeGreaterThan(0);
      }
    }
  });
});

describe("the call depiction obeys the demo laws", () => {
  it("keeps static conversations free of fake controls", () => {
    for (const [name, script] of TRADE_SCRIPTS) {
      const html = renderToStaticMarkup(
        <TradeThread script={script} />,
      );
      expect(html, `${name} added an interactive control`).not.toMatch(
        /<(button|input|textarea|select|a) /,
      );
    }
  });

  it.each(TRADE_SCRIPTS)("%s keeps marketing colours out of the product frame", (_name, script) => {
    const html = renderToStaticMarkup(<TradeThread script={script} />);
    expect(html).not.toContain("--fr-");
    expect(html).not.toContain("2740DE");
  });

  it("writes no em- or en-dashes into any script string (Law 6)", () => {
    for (const [name, script] of TRADE_SCRIPTS) {
      const text = JSON.stringify(script);
      expect(text, `${name} contains a dash`).not.toContain("—");
      expect(text, `${name} contains a dash`).not.toContain("–");
    }
  });
});
