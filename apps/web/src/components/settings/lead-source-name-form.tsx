"use client";

import { useId, useState } from "react";
import type { SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";

const NAME_MAX = 40;

/** Names a lead source in place, wherever the list of them is. */
export function LeadSourceNameForm({
  initialName = "",
  submitLabel,
  onSubmit,
  onClose,
}: {
  initialName?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const errorId = useId();
  const [name, setName] = useState(initialName);
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setIsSaving(true);
    setProblem(null);
    try {
      await onSubmit(name.trim());
      onClose();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : t("settings.leadSourceSaveFailed"));
      setIsSaving(false);
    }
  }

  return (
    <form className="w-full space-y-1.5" onSubmit={(event) => void handleSubmit(event)}>
      <div className="flex items-center gap-2">
        <Input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- The button that opens this form was asking for a name.
          autoFocus
          aria-label={t("settings.leadSourceNameLabel")}
          aria-invalid={problem !== null}
          aria-describedby={problem === null ? undefined : errorId}
          placeholder={t("settings.leadSourceNameLabel")}
          className="min-w-0 flex-1"
          maxLength={NAME_MAX}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={isSaving || name.trim() === ""}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </div>
      {problem !== null && (
        <p id={errorId} className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}
