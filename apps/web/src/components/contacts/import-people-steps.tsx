"use client";

import { canImportVCardProperty, CONTACT_IMPORT_IGNORE } from "@loonext/shared";
import type { VCardPropertyAction, VCardPropertyDeclaration } from "@loonext/shared";
import { useState } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import type { PickedRow } from "@/lib/contacts/contacts-picker";
import {
  answerProperty,
  ignoreRemainingProperties,
  propertyDeclarations,
} from "@/lib/contacts/vcard-properties";
import type { VCardFile } from "@/lib/contacts/vcard-properties";
import { vcardPropertyName } from "@/lib/contacts/vcard-names";

import { FoldedRows } from "./folded-rows";
import { ImportAnswerRow, SkipRestButton } from "./import-answer-row";
import { ImportConfirm } from "./import-confirm";
import type { ImportChoices } from "./import-confirm";

interface StepProps {
  pending: boolean;
  error: string | null;
  onBack: () => void;
}

/**
 * A vCard: what else is on the cards, when there is anything. A note or a group is
 * where a card says "do not contact", so each one is asked about (#248).
 */
export function ImportCardsStep({
  file,
  onImport,
  ...step
}: StepProps & {
  file: VCardFile;
  onImport: (properties: VCardPropertyDeclaration[], choices: ImportChoices) => void;
}) {
  const t = useT();
  const [properties, setProperties] = useState(file.properties);
  const declarations = propertyDeclarations(properties);
  const isAsking = properties.length > 0;
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {t(isAsking ? "contacts.vcardCardsTitle" : "contacts.previewTitle")}
        </DialogTitle>
        {!isAsking && (
          <DialogDescription>
            {t("contacts.previewCounts", { count: file.cards.toLocaleString(t.locale) })}
          </DialogDescription>
        )}
      </DialogHeader>
      {isAsking && (
        <ul className="divide-y divide-border">
          {properties.map((row) => (
            <ImportAnswerRow
              key={row.property}
              name={vcardPropertyName(row.property, t)}
              values={row.values}
              total={row.total}
              question={t("contacts.vcardPropertyQuestion", {
                property: vcardPropertyName(row.property, t),
              })}
              answer={row.answer}
              options={[
                ...(canImportVCardProperty(row.property)
                  ? [{ value: "import", label: t("contacts.vcardImportDetail") }]
                  : []),
                { value: "opted_out", label: t("contacts.answerOptedOut") },
                { value: CONTACT_IMPORT_IGNORE, label: t("contacts.vcardSkipIt") },
              ]}
              onAnswer={(answer) =>
                setProperties((current) =>
                  answerProperty(current, row.property, answer as VCardPropertyAction),
                )
              }
            >
              {row.answer === "opted_out" && (
                <p className="text-sm text-muted-foreground">{t("contacts.doNotTextCards")}</p>
              )}
            </ImportAnswerRow>
          ))}
        </ul>
      )}
      <SkipRestButton
        left={properties.filter((row) => row.answer === null).length}
        onSkip={() => setProperties(ignoreRemainingProperties)}
      />
      <ImportConfirm
        source="file"
        count={file.cards}
        disabled={declarations === null}
        onImport={(choices) => declarations && onImport(declarations, choices)}
        {...step}
      />
    </>
  );
}

/** The people somebody chose from this phone's own contacts. */
export function ImportPickedStep({
  people,
  ...step
}: StepProps & { people: PickedRow[]; onImport: (choices: ImportChoices) => void }) {
  const t = useT();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("contacts.previewTitle")}</DialogTitle>
        <DialogDescription>
          {t("contacts.previewCounts", { count: people.length.toLocaleString(t.locale) })}
        </DialogDescription>
      </DialogHeader>
      <FoldedRows
        rows={people.map(({ name, phone }) => ({
          key: `${name} ${phone}`,
          title: name || phone,
          detail: name && phone,
        }))}
      />
      <ImportConfirm source="picked" count={people.length} {...step} />
    </>
  );
}
