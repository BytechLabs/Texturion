"use client";

import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";

/** What to store for an automatic message: null while it is blank or still the default. */
export function customMessage(draft: string, defaultText: string): string | null {
  const text = draft.trim();
  return text === "" || text === defaultText.trim() ? null : text;
}

/** The message as it arrives. */
export function MessagePreview({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div
        aria-live="polite"
        className="rounded-md border border-border-subtle bg-accent/40 px-3 py-2.5 text-sm whitespace-pre-wrap"
      >
        {text}
      </div>
    </div>
  );
}

/**
 * An automatic message, edited in place. The box starts with the words that go
 * out today, so changing one of them does not mean retyping the rest, and a box
 * left blank goes back to the default.
 */
export function AutoMessageField({
  id,
  label,
  value,
  defaultText,
  maxLength,
  disabled,
  hint,
  status,
  sent,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  value: string;
  defaultText: string;
  maxLength: number;
  disabled: boolean;
  hint?: string;
  /** Shown beside the label, such as whether an autosave went through. */
  status?: ReactNode;
  /** The message as it arrives, drawn only when that differs from what is typed. */
  sent?: { label: string; text: string };
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const t = useT();
  const isCustom = customMessage(value, defaultText) !== null;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor={id} className="text-sm font-medium">
            {label}
          </Label>
          {status}
        </div>
        <Textarea
          id={id}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          rows={3}
          placeholder={defaultText}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            onBlur?.();
            if (value.trim() === "") onChange(defaultText);
          }}
        />
        {hint || isCustom ? (
          <p className="text-xs text-muted-foreground">
            {[hint, isCustom && t("settings.autoMessageClear")].filter(Boolean).join(" ")}
          </p>
        ) : null}
      </div>
      {sent && sent.text !== value.trim() ? (
        <MessagePreview label={sent.label} text={sent.text} />
      ) : null}
    </div>
  );
}
