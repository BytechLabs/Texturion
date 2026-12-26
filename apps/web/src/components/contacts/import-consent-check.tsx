"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';

/**
 * The one question every bulk-contact door has to ask (#226 / #248).
 *
 * Three doors open onto the same upsert — the CSV wizard, a .vcf, and the
 * phone's own address book — and the answer they collect is the only record of
 * why a few thousand strangers may be texted by this business. It is written
 * once, here, because the alternative was what shipped: a server gate no client
 * could satisfy on two routes and no gate at all on the third.
 *
 * It is deliberately NOT pre-ticked. Everywhere else in this product an empty
 * control is a defect and a smart default is the fix, but a default answer to
 * "did these people agree?" is not a convenience, it is the product asserting
 * something on the customer's behalf that only they can know. The friction is
 * the feature.
 */

export type ImportConsentSource = "file" | "picked";

/**
 * What the person is putting their name to, phrased for the door they came
 * through — "this file" is a lie in front of the device picker, where there is
 * no file. It echoes the server's own refusal sentence
 * (CONTACT_IMPORT_CONSENT_REQUIRED) so somebody who manages to hit the gate
 * reads the same claim twice rather than two paraphrases of it.
 */
export function importConsentLabel(
  t: Translate,
  source: ImportConsentSource,
): string {
  return t(
    source === "file"
      ? "contacts.consentLabelFile"
      : "contacts.consentLabelPicked",
  );
}

export function ImportConsentCheck({
  source,
  checked,
  onCheckedChange,
  disabled = false,
  id = "import-consent",
}: {
  source: ImportConsentSource;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useT();
  return (
    <div className="flex items-start gap-3">
      {/* Level with the first line's capitals. */}
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next === true)}
        className="mt-[0.15rem]"
      />
      <Label htmlFor={id} className="block text-sm leading-snug">
        {importConsentLabel(t, source)}
      </Label>
    </div>
  );
}
