"use client";

import type { ReactNode } from "react";

import { AutoMessageField, customMessage } from "@/components/settings/auto-message-field";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import type { CompanyPatch } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";
import { cn } from "@/lib/utils";

/** An automatic message, saved as it is typed. */
export function AutoMessageForm({
  settingKey,
  label,
  hint,
  saved,
  defaultText,
  canEdit,
  sent,
  children,
}: {
  settingKey: "away_message" | "emergency_message" | "mctb_message";
  label: string;
  hint: string;
  /** The owner's own words, or null while the default goes out. */
  saved: string | null;
  defaultText: string;
  canEdit: boolean;
  /** The message as it arrives. */
  sent?: (message: string) => { label: string; text: string };
  /** Anything to say about the message as it is being typed. */
  children?: (message: string) => ReactNode;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const { draft, setDraft, onBlur, state, error } = useDebouncedAutosave({
    value: saved ?? defaultText,
    normalize: (text) => customMessage(text, defaultText) ?? "",
    save: (text) => {
      const patch: CompanyPatch = { [settingKey]: text || null };
      return update.mutateAsync(patch);
    },
  });
  const message = customMessage(draft, defaultText) ?? defaultText;

  return (
    <div className="space-y-4">
      <AutoMessageField
        id={settingKey}
        label={label}
        value={draft}
        defaultText={defaultText}
        maxLength={1000}
        disabled={!canEdit}
        hint={hint}
        status={
          <p
            aria-live="polite"
            className={cn(
              "text-xs text-muted-foreground transition-opacity duration-150",
              state === "saving" || state === "saved" ? "opacity-100" : "opacity-0",
            )}
          >
            {state === "saving" && t("common.saving")}
            {state === "saved" && t("common.saved")}
          </p>
        }
        sent={sent?.(message)}
        onChange={setDraft}
        onBlur={onBlur}
      />
      {children?.(message)}
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {error instanceof ApiError ? error.message : t("settings.saveFailed")}
        </p>
      )}
    </div>
  );
}
