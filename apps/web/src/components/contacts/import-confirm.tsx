"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFooter } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";

import { ImportConsentCheck } from "./import-consent-check";
import type { ImportConsentSource } from "./import-consent-check";

export interface ImportChoices {
  consentAttested: boolean;
  replaceExistingDetails: boolean;
}

/**
 * The foot of every import, whatever the people came from: the consent question
 * and the button it unlocks. The question starts empty each time, because an
 * answer is about one file.
 */
export function ImportConfirm({
  source,
  count,
  disabled = false,
  pending,
  error,
  onBack,
  onImport,
}: {
  source: ImportConsentSource;
  count: number;
  disabled?: boolean;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onImport: (choices: ImportChoices) => void;
}) {
  const t = useT();
  const [consentAttested, setConsentAttested] = useState(false);
  const [replaceExistingDetails, setReplaceExistingDetails] = useState(false);
  const importLabel =
    count === 1
      ? t("contacts.importCountOne")
      : t("contacts.importCount", { count: count.toLocaleString(t.locale) });
  return (
    <>
      <div className="space-y-4">
        <ImportConsentCheck
          source={source}
          checked={consentAttested}
          disabled={pending}
          onCheckedChange={setConsentAttested}
        />
        {source === "file" && (
          <label className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={replaceExistingDetails}
              disabled={pending}
              onCheckedChange={(checked) => setReplaceExistingDetails(checked === true)}
            />
            {t("contacts.replaceExistingDetails")}
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={pending} onClick={onBack}>
          {t("common.back")}
        </Button>
        <Button
          disabled={disabled || count === 0 || !consentAttested || pending}
          onClick={() => onImport({ consentAttested, replaceExistingDetails })}
        >
          {pending ? t("contacts.importing") : importLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
