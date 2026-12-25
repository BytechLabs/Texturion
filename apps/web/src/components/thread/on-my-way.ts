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
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useSendMessage } from "@/lib/api/messages";

/**
 * #520: "On my way, about 20 minutes", sent while walking to the van. On the
 * day of the work it is the button on the line under the customer's name
 * (D245): one press, then how far off they are, and that press sends it.
 *
 * It writes nothing on the task. The text says what somebody said, not where
 * the van is. It goes out through `useSendMessage` like every other text, so
 * the opt-out gate and quiet hours still apply.
 *
 * `contactLocale` is the customer's language, for the words they receive; the
 * button is in the crew's.
 */
export function useOnMyWay(conversationId: string, contactLocale: string | null) {
  const t = useT();
  const company = useCompany();
  const send = useSendMessage(conversationId);
  const [sent, setSent] = useState(false);

  async function sendEta(minutes: number) {
    try {
      await send.mutateAsync({
        body: onMyWayText(minutes, copyFor(resolveLocale(contactLocale, company.data?.locale ?? null)).onMyWay),
      });
      setSent(true);
    } catch (error) {
      // A refusal is usually a rule (they opted out), and the server says which.
      toast.error(error instanceof ApiError ? error.message : t("thread.sendFailed"));
    }
  }

  const action: NextAction = {
    label: t(ON_MY_WAY_COPY.action),
    busy: send.isPending,
    // Said where the choice is made, so the press that sends is no surprise.
    heading: t(ON_MY_WAY_COPY.prompt),
    note: t(ON_MY_WAY_COPY.gated_note),
    actions: ON_MY_WAY_PRESETS.map((minutes) => ({
      id: String(minutes),
      label: onMyWayPresetLabel(minutes),
      onSelect: () => void sendEta(minutes),
    })),
  };
  return { action, sent };
}
