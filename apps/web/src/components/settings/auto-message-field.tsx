"use client";

import { messageFromBox, messageInBox, messageWords } from "@loonext/shared";
import type { MergeFieldToken, MessageWords } from "@loonext/shared";
import type { ComponentProps, ReactNode } from "react";

import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/** What to store for an automatic message: null while it is blank or still the default. */
export function customMessage(draft: string, defaultText: string): string | null {
  const text = draft.trim();
  return text === "" || text === defaultText.trim() ? null : text;
}

/** The message as it arrives, under a label where nothing above it says what it is. */
export function MessagePreview({ label, text }: { label?: string; text: string }) {
  return (
    <div className="space-y-1.5">
      {label && <p className="text-xs font-medium text-muted-foreground">{label}</p>}
      <div
        aria-live="polite"
        className="rounded-md border border-border-subtle bg-accent/40 px-3 py-2.5 text-sm whitespace-pre-wrap"
      >
        {text}
      </div>
    </div>
  );
}

/** What this message's box shows for the {tokens} it can carry, in the reader's language. */
export function useMessageWords(
  tokens: readonly MergeFieldToken[],
  businessName: string,
): MessageWords {
  return messageWords(tokens, businessName, useT());
}

/** A box for a message with {tokens} in it. `value` and `onChange` are the text as it is stored. */
export function MessageBox({
  value,
  words,
  placeholder,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> & {
  value: string;
  words: MessageWords;
  onChange: (value: string) => void;
}) {
  return (
    <Textarea
      {...props}
      value={messageInBox(value, words)}
      placeholder={placeholder && messageInBox(placeholder, words)}
      onChange={(event) => onChange(messageFromBox(event.target.value, value, words))}
    />
  );
}

const NO_WORDS: MessageWords = new Map();

/**
 * An automatic message, edited in place. The box starts with the words that go
 * out today, so changing one of them does not mean retyping the rest, and a box
 * left blank goes back to the default.
 */
export function AutoMessageField({
  label,
  value,
  words = NO_WORDS,
  defaultText,
  maxLength,
  disabled,
  hint,
  status,
  onChange,
  onBlur,
}: {
  /** For a screen reader. The card already says which message this is. */
  label: string;
  value: string;
  words?: MessageWords;
  defaultText: string;
  maxLength: number;
  disabled: boolean;
  hint?: string;
  /** Under the box, such as whether an autosave went through. */
  status?: ReactNode;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const t = useT();
  const isCustom = customMessage(value, defaultText) !== null;
  const notes = [hint, isCustom && t("settings.autoMessageClear")].filter(Boolean).join(" ");
  return (
    <div className="space-y-2">
      <MessageBox
        aria-label={label}
        value={value}
        words={words}
        disabled={disabled}
        maxLength={maxLength}
        rows={3}
        placeholder={defaultText}
        onChange={onChange}
        onBlur={() => {
          onBlur?.();
          if (value.trim() === "") onChange(defaultText);
        }}
      />
      {(notes || status) && (
        // A status that comes and goes sits in the space the card leaves under the box.
        <div
          className={cn(
            "flex items-baseline justify-between gap-3 text-xs text-muted-foreground",
            !notes && "-mt-1 -mb-4 leading-none",
          )}
        >
          <p>{notes}</p>
          {status}
        </div>
      )}
    </div>
  );
}
