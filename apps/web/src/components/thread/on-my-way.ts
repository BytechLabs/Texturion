import { useState } from "react";
import { toast } from "sonner";

import {
  copyFor,
  ON_MY_WAY_COPY,
  ON_MY_WAY_PRESETS,
  onMyWayPresetLabel,
  onMyWayText,
  resolveLocale,
} from "@loonext/shared";

import type { NextAction } from "@/components/thread/use-money";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useSendMessage } from "@/lib/api/messages";
import type { OnMyWayChoice } from "@/lib/api/types";

/** What each choice sends, in the customer's language. The button itself is in the crew's. */
export function onMyWayChoices(contactLocale: string | null, companyLocale: string | null): OnMyWayChoice[] {
  const words = copyFor(resolveLocale(contactLocale, companyLocale)).onMyWay;
  return ON_MY_WAY_PRESETS.map((minutes) => ({ minutes, text: onMyWayText(minutes, words) }));
}

/**
 * #520: "On my way, about 20 minutes", sent while walking to the van. On the
 * day of the work it is the button on the line under the customer's name
 * (D245) and on the task itself (D296): one press, then how far off they are,
 * and that press sends it.
 *
 * It writes nothing on the task. The text says what somebody said, not where
 * the van is. It goes out through `useSendMessage` like every other text, so
 * the opt-out gate and quiet hours still apply.
 */
export function useOnMyWay(conversationId: string, choices: readonly OnMyWayChoice[], onSent?: () => void) {
  const t = useT();
  const send = useSendMessage(conversationId);
  const [sent, setSent] = useState(false);
  /** The answer may have been lost after the text went out, so pressing the same again never sends a second one. */
  const [unsure, setUnsure] = useState<{ text: string; key: string } | null>(null);

  async function say(text: string) {
    const attempt = unsure?.text === text ? unsure : { text, key: crypto.randomUUID() };
    setUnsure(attempt);
    try {
      await send.mutateAsync({ body: text, idempotencyKey: attempt.key });
      setSent(true);
      setUnsure(null);
      onSent?.();
    } catch (error) {
      // A refusal is usually a rule (they opted out), and the server says which.
      toast.error(error instanceof ApiError ? error.message : t("thread.sendFailed"));
    }
  }

  const action: NextAction = {
    label: t(ON_MY_WAY_COPY.action),
    busy: send.isPending,
    // It says that pressing one sends a text, so that is no surprise.
    heading: t(ON_MY_WAY_COPY.prompt),
    actions: choices.map(({ minutes, text }) => ({
      id: String(minutes),
      label: onMyWayPresetLabel(minutes),
      onSelect: () => void say(text),
    })),
  };
  return { action, sent };
}
