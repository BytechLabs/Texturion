"use client";

import {
  SUPPORT_EMAIL,
  SUPPORT_FIX_PROMISE_KEY,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_RESPONSE_TIME_KEY,
} from "@loonext/shared";
import { useState } from "react";
import type { SubmitEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { sayWith, useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useSendSupportMessage } from "@/lib/api/support";

/** Writes to us. A form opened from a notice may be sent without a word. */
export function SupportMessageForm({
  about,
  onSent,
}: {
  about?: string;
  onSent?: () => void;
}) {
  const t = useT();
  const say = sayWith(t);
  const [message, setMessage] = useState("");
  const send = useSendSupportMessage(about);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    send.mutate(message.trim(), {
      onSuccess: ({ reply_to }) => {
        setMessage("");
        toast.success(t("settings.helpSent", { email: reply_to }));
        onSent?.();
      },
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Textarea
        aria-label={t("settings.helpMessageTitle")}
        placeholder={t(about ? "settings.helpReportHint" : "settings.helpMessageHint")}
        className="min-h-28"
        maxLength={SUPPORT_MESSAGE_MAX}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
      />
      {send.error && (
        <p role="alert" className="text-sm text-destructive">
          {send.error instanceof ApiError ? send.error.message : t("common.somethingWentWrong")}
        </p>
      )}
      <Button
        type="submit"
        className="w-full sm:w-auto"
        disabled={send.isPending || (!about && message.trim() === "")}
      >
        {t(send.isPending ? "settings.helpSending" : "settings.helpSend")}
      </Button>
      <p className="text-sm text-muted-foreground">
        {t("settings.helpReplyPromise", { time: say(SUPPORT_RESPONSE_TIME_KEY) })}{" "}
        {say(SUPPORT_FIX_PROMISE_KEY)} {t("settings.helpAttached")}{" "}
        {t("settings.helpEmailPhoto")}{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="underline underline-offset-2">
          {SUPPORT_EMAIL}
        </a>
        .
      </p>
    </form>
  );
}
