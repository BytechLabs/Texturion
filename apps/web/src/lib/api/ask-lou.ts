"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type { Translate } from "@/i18n/translate";
import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys } from "./keys";

/** The server takes this many characters, and this many earlier questions. */
export const ASK_LOU_QUESTION_CHARS = 500;
const EARLIER = 3;

export type LouSourceKind = "conversation" | "note" | "task" | "contact" | "call" | "payment" | "quote" | "file" | "photo";

export type LouSourceState =
  | "late" | "done" | "paid" | "refunded" | "disputed" | "cancelled" | "accepted" | "declined" | "expired" | "withdrawn";

/** A record behind an answer. Mirrors `LouSource` in apps/api/src/lou/records.ts. */
export interface LouSource {
  kind: LouSourceKind;
  id: string;
  conversation_id: string | null;
  message_id: string | null;
  /** Empty for a picture, and for somebody without a name or a number. */
  title: string;
  text: string;
  /** Whether the crew wrote `text` to the customer. */
  from_crew: boolean;
  at: string | null;
  /** Whether `at` is a day without a time. */
  all_day: boolean;
  /** Whether the answer already says the day. */
  hour_only: boolean;
  amount_cents: number | null;
  currency: string | null;
  /** How it ended, or that it is late. Null for anything else open. */
  state: LouSourceState | null;
}

export type AskLouReason =
  | "disabled"
  | "unavailable"
  | "rate_limited"
  | "over_cap"
  | "subscription_inactive"
  | "model_error"
  | "unusable_output";

interface AskLouResponse {
  answer: string | null;
  sources: LouSource[];
  reason: AskLouReason | null;
}

export interface LouTurn {
  id: string;
  question: string;
  /** Null while Lou is still looking. */
  result: AskLouResponse | null;
}

const UNREACHABLE: AskLouResponse = { answer: null, sources: [], reason: "unavailable" };

export function askLouFailure(reason: AskLouReason | null, t: Translate): string {
  switch (reason) {
    case "disabled": {
      return t("shell.louAskOff");
    }
    case "rate_limited": {
      return t("shell.louAskTooFast");
    }
    case "over_cap": {
      return t("shell.louLimitReached");
    }
    case "subscription_inactive": {
      return t("thread.louPausedForBilling");
    }
    case "unusable_output": {
      return t("shell.louAskUnclear");
    }
    default: {
      return t("shell.louAskFailed");
    }
  }
}

/** Whether asking the same thing again can end differently. */
export function canAskAgain(reason: AskLouReason | null): boolean {
  return reason === "model_error" || reason === "unavailable" || reason === "rate_limited";
}

/**
 * The questions asked in this sitting. They live in the query cache and
 * nowhere else, so opening a record and coming back finds the answer still
 * there, and signing out or reloading forgets it. An answer that arrives after
 * somebody left the page is there when they return.
 */
export function useAskLou() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const { data: turns } = useQuery<LouTurn[]>({
    queryKey: keys.askLou(companyId),
    queryFn: () => [],
    initialData: [],
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const send = useCallback(
    async (id: string, question: string) => {
      const key = keys.askLou(companyId);
      const before = queryClient.getQueryData<LouTurn[]>(key) ?? [];
      const asked = { id, question, result: null };
      const isAgain = before.some((turn) => turn.id === id);
      queryClient.setQueryData<LouTurn[]>(
        key,
        isAgain ? before.map((turn) => (turn.id === id ? asked : turn)) : [...before, asked],
      );

      const earlier = before
        .flatMap(({ id: other, question: was, result }) =>
          other !== id && result?.answer ? [{ question: was, answer: result.answer }] : [])
        .slice(-EARLIER);
      const result = await apiFetch<AskLouResponse>("/v1/lou/ask", {
        method: "POST",
        companyId,
        body: { question, earlier },
      }).catch(() => UNREACHABLE);
      queryClient.setQueryData<LouTurn[]>(key, (now = []) =>
        now.map((turn) => (turn.id === id ? { ...turn, result } : turn)));
      // The month's count, and the switch if somebody just turned it off.
      void queryClient.invalidateQueries({ queryKey: keys.usage(companyId) });
      if (result.reason === "disabled") {
        void queryClient.invalidateQueries({ queryKey: keys.aiSettings(companyId) });
      }
    },
    [companyId, queryClient],
  );

  return {
    turns,
    isAsking: turns.some((turn) => turn.result === null),
    ask: (question: string) => void send(crypto.randomUUID(), question),
    askAgain: (turn: LouTurn) => void send(turn.id, turn.question),
    clear: () => queryClient.setQueryData<LouTurn[]>(keys.askLou(companyId), []),
  };
}
