"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { ApiError } from "./error";
import { keys } from "./keys";

/** The server takes this many characters of one thing said, and this many things said. */
export const LOU_SAID_CHARS = 4000;
const LOU_SAID_SENT = 40;

/** Who wrote a record's words, as far as the record says. */
export type LouWrittenBy = "customer" | "crew" | "unknown";

/**
 * One piece of an answer, and whose words it is. Mirrors `LouPart` in
 * apps/api/src/ai/lou-facts.ts. The pieces in order are the whole answer: a
 * screen draws each as what it is and leaves none out.
 */
export type LouPart =
  /** Lou's own wording around the facts. */
  | { kind: "lou"; text: string }
  /** One value of one record, written by the server from what was read. */
  | {
      kind: "record";
      text: string;
      shape: "words" | "value";
      lookup: string;
      table: string | null;
      column: string;
      writtenBy: LouWrittenBy;
      /** Filled into a draft. */
      draft?: true;
    }
  /** Loonext's own words: what was looked for and which column a value is. With `shape`, a figure it worked out from the records: a count, a sum, the time now. */
  | { kind: "server"; text: string; shape?: "value" }
  /** What Lou worked out itself, which no record holds. */
  | { kind: "own"; text: string }
  /** Lou's words in a draft for the person to send. */
  | { kind: "draft"; text: string };

/** One lookup behind an answer, in plain words. */
export interface LouLookedAt {
  ref: string;
  words: string;
  found: number;
  more: boolean;
}

export type LouOutcome =
  | "answered"
  | "found_only"
  | "busy"
  | "stepped_back"
  | "out_of_budget"
  | "out_of_time"
  | "out_of_turns"
  | "model_failed"
  | "not_shown"
  | "not_allowed"
  | "not_set_up"
  | "no_plan"
  | "over_day"
  | "over_month"
  | "purse_unknown"
  | "nothing_asked";

/** What the server says over a draft and beside Lou's own working, and the marks round a record's words. */
export interface LouWords {
  draft: string;
  own: string;
  quote: [string, string];
}

/** One value on a card. Mirrors `LouCardValue` in apps/api/src/ai/lou-card.ts. */
export interface LouCardValue {
  text: string;
  /** Of a record: which one it is among others of its name. Drawn beside the name, never as part of it. */
  which: string | null;
  /** The name is somebody's own words cut short, so it is drawn as a quotation. */
  quoted: boolean;
}

export interface LouCardLine {
  label: string;
  /** One entry for a value, one for each record of a list. Never joined into one run of words. */
  now: LouCardValue[];
  was: LouCardValue[] | null;
  /** Words as they would be sent or saved: drawn whole, as a quotation. */
  words: boolean;
  kept: boolean;
}

/** How much one press may cover: every change inside the crew of an answer, or this one alone. */
export type LouPressKind = "crew_change" | "careful" | "customer_or_money";

/** What Lou proposes, in the server's words. Mirrors `LouCard`. */
export interface LouCard {
  title: string;
  about: LouCardValue | null;
  lines: LouCardLine[];
  hears: string[];
  notes: string[];
  written: string | null;
  press: LouPressKind;
}

/** One proposal that waits for its person. The id names the proposal and no record. */
export interface LouWaiting {
  id: string;
  set: string;
  card: LouCard;
}

export interface LouAnswer {
  outcome: LouOutcome;
  answer: string | null;
  parts: LouPart[];
  looked_at: LouLookedAt[];
  /** With an answer, the server's own words for the screen, in the answer's language. */
  words: LouWords | null;
  /** What Lou proposed with this answer. Nothing of it happens until its person confirms. */
  waiting: LouWaiting[];
  /** Lou proposed something and none of it waits. */
  lost: boolean;
}

/**
 * How a proposal ended. `failed` means nobody can tell whether it happened, so the
 * screen says to look before asking again. `gone`: it no longer waited.
 */
export type LouEnded = "done" | "refused" | "changed" | "not_allowed" | "gone" | "not_run" | "failed" | "dismissed" | "undone" | "back_unknown";

export interface LouDecision {
  ended: LouEnded;
  /** The kind of a refusal, where the server gave one. */
  code: string | null;
  /** It can still be put back. */
  undo: boolean;
}

export interface LouTurn {
  id: string;
  question: string;
  /** Null while Lou is still looking. */
  result: LouAnswer | null;
  /** How each proposal of the answer ended, by the proposal's id. One that still waits is not in it. */
  decided: Record<string, LouDecision>;
  /** The proposals a press is on its way for. */
  pressing: string[];
  /** Pressed, and no answer came back: nobody can tell whether it went through. Pressing the same again is safe. */
  unanswered: string[];
}

/** The answer when the server could not be reached at all. */
const UNREACHABLE: LouAnswer = { outcome: "model_failed", answer: null, parts: [], looked_at: [], words: null, waiting: [], lost: false };

/** What went wrong with a press that ended nothing, for the screen to say once. */
export type LouPressProblem = "unreachable" | "busy" | "not_as_shown" | "undo_refused" | "undo_changed";

interface PressedOne {
  outcome: string;
  code?: string | null;
  undo?: boolean;
}

interface PressedSet {
  outcome: string;
  results?: { id: string; outcome: string; code: string | null; undo: boolean }[];
  waiting?: string[];
}

/**
 * A change inside the crew that ends in nothing outside it. Only these go together with
 * one press. One that can end in a text to a customer is pressed alone, like anything
 * that reaches a customer or money.
 */
export const louGoesTogether = (card: LouCard) => card.press === "crew_change" && card.hears.length === 0;

/**
 * What one press covers, in the order Lou proposed: the changes of one answer that stay
 * inside the crew together, where the first of them stands, and every other proposal alone.
 */
export function louProposalBlocks(waiting: readonly LouWaiting[]): LouWaiting[][] {
  const blocks: LouWaiting[][] = [];
  const crews = new Map<string, LouWaiting[]>();
  for (const one of waiting) {
    const crew = louGoesTogether(one.card) ? crews.get(one.set.toLowerCase()) : undefined;
    if (crew !== undefined) {
      crew.push(one);
      continue;
    }
    const block = [one];
    if (louGoesTogether(one.card)) crews.set(one.set.toLowerCase(), block);
    blocks.push(block);
  }
  return blocks;
}

/** The first thing a proposal would set, and what is said around it, apart from the record it is about. */
function firstChangeOf(card: LouCard): string {
  const [line] = card.lines;
  return JSON.stringify([card.title, card.press, line?.label, line?.now, line?.kept, card.hears, card.notes, card.written]);
}

/**
 * The proposals of one press that would set the same first thing, next to each other, so
 * a list says that change once with each record under it. A record that gets more than
 * the others says the rest on its own row. Words somebody would read are never shared:
 * each stands whole beside its own record.
 */
export function louSameChanges(step: readonly LouWaiting[]): LouWaiting[][] {
  const groups: LouWaiting[][] = [];
  const shares = (card: LouCard) => card.about !== null && card.lines.length > 0 && !card.lines.some((line) => line.words);
  for (const one of step) {
    const group = groups.at(-1);
    const first = group?.[0];
    if (group !== undefined && first !== undefined && shares(first.card) && shares(one.card) && firstChangeOf(first.card) === firstChangeOf(one.card)) group.push(one);
    else groups.push([one]);
  }
  return groups;
}

/** The ways a press ends a proposal. Anything else the server says left it waiting. */
const ENDS: ReadonlySet<string> = new Set(["done", "refused", "changed", "not_allowed", "gone", "not_run", "failed"]);

const sameId = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** The answer the server sent, with nothing missing that the screen reads. An older server sends no proposals. */
function whole(answer: LouAnswer): LouAnswer {
  return { ...answer, waiting: Array.isArray(answer.waiting) ? answer.waiting : [] };
}

/** Whether asking the same thing again can end differently. */
export function canAskLouAgain(outcome: LouOutcome): boolean {
  return ["busy", "stepped_back", "out_of_time", "model_failed", "purse_unknown"].includes(outcome);
}

/**
 * What was said so far, as the server takes it: each question that got an
 * answer and that answer, then the new question. A question Lou could not
 * answer is left out, so Lou is never told it said something it did not.
 */
export function louSaid(earlier: readonly LouTurn[], question: string) {
  const said = earlier.flatMap(({ question: asked, result }) =>
    result?.answer
      ? [
          { role: "user" as const, content: asked.slice(0, LOU_SAID_CHARS) },
          { role: "assistant" as const, content: result.answer.slice(0, LOU_SAID_CHARS) },
        ]
      : [],
  );
  // Whole pairs from the end, with room for the question.
  const kept = said.slice(-(LOU_SAID_SENT - 2));
  return [...kept, { role: "user" as const, content: question.slice(0, LOU_SAID_CHARS) }];
}

/**
 * The questions asked in this sitting. They live in the query cache and
 * nowhere else, so opening a record and coming back finds the answer still
 * there, and signing out or reloading forgets it.
 */
export function useLou() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const { data: turns } = useQuery<LouTurn[]>({
    queryKey: keys.lou(companyId),
    queryFn: () => [],
    initialData: [],
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const send = useCallback(
    async (id: string, question: string) => {
      const key = keys.lou(companyId);
      const before = queryClient.getQueryData<LouTurn[]>(key) ?? [];
      const asked: LouTurn = { id, question, result: null, decided: {}, pressing: [], unanswered: [] };
      const isAgain = before.some((turn) => turn.id === id);
      queryClient.setQueryData<LouTurn[]>(
        key,
        isAgain ? before.map((turn) => (turn.id === id ? asked : turn)) : [...before, asked],
      );
      const earlier = before.filter((turn) => turn.id !== id);
      const result = await apiFetch<LouAnswer>("/v1/lou/answers", {
        method: "POST",
        companyId,
        body: { said: louSaid(earlier, question) },
      })
        .then(whole)
        .catch(() => UNREACHABLE);
      queryClient.setQueryData<LouTurn[]>(key, (now = []) =>
        now.map((turn) => (turn.id === id ? { ...turn, result } : turn)));
    },
    [companyId, queryClient],
  );

  /** Change one turn as it stands now, so two answers that arrive together both count. */
  const change = useCallback(
    (turnId: string, how: (turn: LouTurn) => LouTurn) => {
      queryClient.setQueryData<LouTurn[]>(keys.lou(companyId), (now = []) => now.map((turn) => (turn.id === turnId ? how(turn) : turn)));
    },
    [companyId, queryClient],
  );

  const post = useCallback(
    <T,>(path: string, body?: unknown) => apiFetch<T>(`/v1/lou/${path}`, { method: "POST", companyId, ...(body === undefined ? {} : { body }) }),
    [companyId],
  );

  /**
   * Confirm these proposals of one turn, and leave those out first. One proposal is pressed
   * alone. Several are the changes inside the crew of one answer and go with one press, which
   * names exactly the ones the person was shown. Says what went wrong where nothing ended.
   */
  const confirm = useCallback(
    async (turnId: string, ids: readonly string[], leftOut: readonly string[] = [], set?: string): Promise<LouPressProblem | null> => {
      const busy = [...ids, ...leftOut];
      change(turnId, (turn) => ({ ...turn, pressing: [...turn.pressing, ...busy] }));
      const decide = (decided: Record<string, LouDecision>) => change(turnId, (turn) => ({ ...turn, decided: { ...turn.decided, ...decided } }));
      const free = () => change(turnId, (turn) => ({ ...turn, pressing: turn.pressing.filter((id) => !busy.includes(id)) }));
      let isPressed = false;
      try {
        // None of these depends on another, so they go together and the list changes once.
        const left = await Promise.all(leftOut.map((id) => post<{ outcome: string }>(`proposals/${id}/dismiss`).catch(() => null)));
        decide(
          Object.fromEntries(
            leftOut.flatMap((id, at) => {
              const outcome = left[at]?.outcome;
              return outcome === "dismissed" || outcome === "gone" ? [[id, { ended: outcome, code: null, undo: false }]] : [];
            }),
          ),
        );
        if (left.includes(null)) return "unreachable";
        if (left.some((one) => one?.outcome !== "dismissed" && one?.outcome !== "gone")) return "busy";
        const [only] = ids;
        if (only === undefined) return null;
        isPressed = true;
        if (ids.length === 1 || set === undefined) {
          const pressed = await post<PressedOne>(`proposals/${only}/press`);
          if (!ENDS.has(pressed.outcome)) return "busy";
          decide({ [only]: { ended: pressed.outcome as LouEnded, code: pressed.code ?? null, undo: pressed.undo === true } });
          return null;
        }
        const pressed = await post<PressedSet>(`sets/${set}/press`, { proposals: ids });
        if (pressed.outcome === "not_as_shown") {
          // The ones that no longer wait are taken away, and the person sees what is left before pressing again.
          const still = pressed.waiting ?? [];
          decide(Object.fromEntries(ids.filter((id) => !still.some((one) => sameId(one, id))).map((id) => [id, { ended: "gone" as const, code: null, undo: false }])));
          return "not_as_shown";
        }
        if (pressed.outcome === "done" || pressed.outcome === "stopped") {
          const results = pressed.results ?? [];
          decide(
            Object.fromEntries(
              ids.map((id) => {
                const result = results.find((one) => sameId(one.id, id));
                // One the answer does not speak of: nobody can tell.
                if (result === undefined || !ENDS.has(result.outcome)) return [id, { ended: "failed" as const, code: null, undo: false }];
                return [id, { ended: result.outcome as LouEnded, code: result.code, undo: result.undo }];
              }),
            ),
          );
          return null;
        }
        if (!ENDS.has(pressed.outcome)) return "busy";
        // None of them ran, and why.
        decide(Object.fromEntries(ids.map((id) => [id, { ended: pressed.outcome as LouEnded, code: null, undo: false }])));
        return null;
      } catch (error) {
        // The press left and nothing came back, or the server broke while it ran. It may have gone through, so the
        // card says so and stays. A plain no from the server (4xx) comes before anything runs.
        const isNo = error instanceof ApiError && error.status >= 400 && error.status < 500;
        if (isPressed && !isNo) {
          // It stays said until the proposal is known to have ended, whatever a later press answers.
          change(turnId, (turn) => ({ ...turn, unanswered: [...new Set([...turn.unanswered, ...ids])] }));
          return null;
        }
        return "unreachable";
      } finally {
        free();
      }
    },
    [change, post],
  );

  const dismiss = useCallback((turnId: string, ids: readonly string[]) => confirm(turnId, [], ids), [confirm]);

  /** Put back what these proposals changed, the last one first. Stops at the first that is not put back. */
  const undo = useCallback(
    async (turnId: string, ids: readonly string[]): Promise<LouPressProblem | null> => {
      change(turnId, (turn) => ({ ...turn, pressing: [...turn.pressing, ...ids] }));
      const decide = (id: string, decision: LouDecision) => change(turnId, (turn) => ({ ...turn, decided: { ...turn.decided, [id]: decision } }));
      let asked: string | undefined;
      try {
        for (const id of ids.toReversed()) {
          asked = id;
          const back = await post<{ outcome: string; code: string | null }>(`proposals/${id}/undo`);
          if (back.outcome === "undone") {
            decide(id, { ended: "undone", code: null, undo: false });
            continue;
          }
          // Still done, and known to be: somebody changed it since, or the app said no. That way back is no longer offered.
          if (back.outcome === "changed" || back.outcome === "not_allowed") {
            decide(id, { ended: "done", code: null, undo: false });
            return back.outcome === "changed" ? "undo_changed" : "undo_refused";
          }
          if (back.outcome === "refused") return "undo_refused";
          if (back.outcome === "busy") return "busy";
          // Anything else, an Undo that was already taken among them: nobody can tell whether it was put back.
          decide(id, { ended: "back_unknown", code: null, undo: false });
          return null;
        }
        return null;
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return "unreachable";
        // Asked, and no answer came back: it may have been put back.
        if (asked !== undefined) decide(asked, { ended: "back_unknown", code: null, undo: false });
        return null;
      } finally {
        change(turnId, (turn) => ({ ...turn, pressing: turn.pressing.filter((id) => !ids.includes(id)) }));
      }
    },
    [change, post],
  );

  return {
    turns,
    isAsking: turns.some((turn) => turn.result === null),
    ask: (question: string) => void send(crypto.randomUUID(), question),
    askAgain: (turn: LouTurn) => void send(turn.id, turn.question),
    clear: () => queryClient.setQueryData<LouTurn[]>(keys.lou(companyId), []),
    confirm,
    dismiss,
    undo,
  };
}
