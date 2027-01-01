"use client";

import { Send } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { LOU_SAID_CHARS } from "@/lib/api/lou";
import { usePointerCoarse } from "@/lib/use-pointer-coarse";
import { cn } from "@/lib/utils";

export function AskField({
  isWaiting,
  onAsk,
  placeholder,
  className,
}: {
  /** An answer is on its way. The next question can be typed, but not sent. */
  isWaiting: boolean;
  onAsk: (question: string) => void;
  placeholder: string;
  className?: string;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const question = draft.trim();
  const isTouch = usePointerCoarse();
  const field = useRef<HTMLTextAreaElement>(null);

  function send() {
    if (!question || isWaiting) return;
    onAsk(question);
    setDraft("");
    // The keyboard would cover the answer.
    if (isTouch) field.current?.blur();
  }

  return (
    <form
      // The ground goes on a little under the field, so nothing scrolls by between it and the phone's bottom bar.
      className={cn("app-ground py-4 after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-app-ground after:content-[''] md:after:hidden", className)}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="flex items-end gap-2 rounded-app-card border border-app-line bg-app-paper p-1.5 pl-4 transition-[border-color,box-shadow] focus-within:border-app-olive focus-within:ring-[3px] focus-within:ring-app-tint">
        <textarea
          ref={field}
          aria-label={t("shell.louAskSend")}
          className="field-sizing-content max-h-40 min-h-9 w-full resize-none bg-transparent py-1.5 text-base text-app-ink outline-none placeholder:text-app-muted md:text-sm md:leading-6"
          rows={1}
          enterKeyHint="send"
          maxLength={LOU_SAID_CHARS}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        <Button type="submit" size="icon" aria-label={t("shell.louAskSend")} disabled={!question || isWaiting}>
          <Send className="size-4" strokeWidth={1.75} aria-hidden />
        </Button>
      </div>
    </form>
  );
}
