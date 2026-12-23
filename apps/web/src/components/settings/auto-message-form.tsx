"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { AutoMessageField, customMessage } from "@/components/settings/auto-message-field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import type { CompanyPatch } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";

/** An automatic message with its own save button, shown once the words differ. */
export function AutoMessageForm({
  settingKey,
  label,
  hint,
  saved,
  defaultText,
  canEdit,
  saveLabel,
  savedNotice,
  sent,
  children,
}: {
  settingKey: "away_message" | "emergency_message";
  label: string;
  hint: string;
  /** The owner's own words, or null while the default goes out. */
  saved: string | null;
  defaultText: string;
  canEdit: boolean;
  saveLabel: string;
  savedNotice: string;
  /** The message as it arrives. */
  sent?: (message: string) => { label: string; text: string };
  /** Anything to say about the message as it is being typed. */
  children?: (message: string) => ReactNode;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const savedText = saved ?? defaultText;
  const [seed, setSeed] = useState(savedText);
  const [draft, setDraft] = useState(savedText);
  if (seed !== savedText) {
    setSeed(savedText);
    setDraft(savedText);
  }
  const custom = customMessage(draft, defaultText);
  const message = custom ?? defaultText;

  function save() {
    const patch: CompanyPatch = { [settingKey]: custom };
    update.mutate(patch, {
      onSuccess: () => toast.success(savedNotice),
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("settings.saveFailed")),
    });
  }

  return (
    <div className="space-y-4">
      <AutoMessageField
        id={settingKey}
        label={label}
        value={draft}
        defaultText={defaultText}
        maxLength={1000}
        disabled={!canEdit || update.isPending}
        hint={hint}
        sent={sent?.(message)}
        onChange={setDraft}
      />
      {children?.(message)}
      {canEdit && custom !== customMessage(savedText, defaultText) && (
        <Button onClick={save} disabled={update.isPending}>
          {update.isPending ? t("common.saving") : saveLabel}
        </Button>
      )}
    </div>
  );
}
