"use client";

import {
  CONTACT_IMPORT_COLUMN_SAMPLE_LIMIT,
  CONTACT_IMPORT_IGNORE,
  FLAG_FALSE_SPELLINGS,
  FLAG_TRUE_SPELLINGS,
  unreadableFlagValues,
} from "@loonext/shared";
import type { ContactImportColumnDeclaration } from "@loonext/shared";
import { useMemo, useState } from "react";

import { WarnBadge } from "@/components/settings/warn-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import {
  answerColumn,
  answerRemaining,
  buildPreview,
  decideColumns,
  IMPORT_FIELDS,
  summarizePreview,
} from "@/lib/contacts/csv-import";
import type {
  ColumnAnswer,
  CsvRow,
  ImportColumn,
  ImportField,
  PreviewRow,
} from "@/lib/contacts/csv-import";
import { importReason } from "@/lib/contacts/import-summary";
import { formatPhone } from "@/lib/format/phone";

import { FoldedRows } from "./folded-rows";
import { ImportAnswerRow, SkipRestButton } from "./import-answer-row";
import { ImportConfirm } from "./import-confirm";
import type { ImportChoices } from "./import-confirm";

const ANSWER_LABEL_KEYS: Record<ImportField | "ignore", MessageKey> = {
  phone: "contacts.answerPhone",
  name: "contacts.answerName",
  first_name: "contacts.answerFirstName",
  last_name: "contacts.answerLastName",
  address: "contacts.answerAddress",
  notes: "contacts.answerNotes",
  other_phone: "contacts.answerOtherPhone",
  email: "contacts.answerEmail",
  business_name: "contacts.answerBusinessName",
  tags: "contacts.answerTags",
  custom_fields: "contacts.answerCustomFields",
  opted_out: "contacts.answerOptedOut",
  ignore: "contacts.vcardSkipIt",
};

/** Skipping comes last: it can end in a text to somebody who asked not to get one. */
const ANSWERS: readonly NonNullable<ColumnAnswer>[] = [...IMPORT_FIELDS, CONTACT_IMPORT_IGNORE];

/** A column with no title goes by its place, as it does when the server refuses it. */
function columnLabel(column: { header: string; index: number }, t: Translate): string {
  return column.header === ""
    ? t("contacts.columnNoHeader", { number: column.index + 1 })
    : t("contacts.columnQuoted", { header: column.header });
}

/**
 * The two steps of a CSV: what each column is, then who will be imported.
 *
 * #248: every column is on screen, also the ones we worked out, and none is skipped
 * unless somebody says so. A "do not call" column dropped in silence texts people
 * who asked not to be texted.
 */
export function ImportCsvSteps({
  rows,
  columns: found,
  pending,
  error,
  onBack,
  onImport,
}: {
  rows: readonly CsvRow[];
  columns: readonly ImportColumn[];
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onImport: (
    columns: ContactImportColumnDeclaration[],
    preview: PreviewRow[],
    choices: ImportChoices,
  ) => void;
}) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  // The ones we couldn't work out first. A row keeps its place once it is answered.
  const [columns, setColumns] = useState<ImportColumn[]>(() =>
    found.toSorted((a, b) => Number(a.answer !== null) - Number(b.answer !== null)),
  );
  // A sign on every row would say nothing.
  const isAnyRecognised = found.some((column) => column.answer !== null);
  const decision = useMemo(
    () => decideColumns(columns.toSorted((a, b) => a.index - b.index)),
    [columns],
  );
  const preview = useMemo(
    () => (checking ? buildPreview(rows, decision.mapping) : []),
    [checking, rows, decision.mapping],
  );

  // Anything but yes, no or blank in a do-not-text column stops the import: read as
  // nothing, it would text the people it was about.
  const flag = decision.mapping.opted_out;
  const unreadable = useMemo(
    () => (flag === undefined ? [] : unreadableFlagValues(rows.map((row) => row.cells), flag)),
    [flag, rows],
  );

  if (checking && decision.declarations !== null) {
    const { declarations } = decision;
    return (
      <PreviewStep
        preview={preview}
        pending={pending}
        error={error}
        onBack={() => setChecking(false)}
        onImport={(choices) => onImport(declarations, preview, choices)}
      />
    );
  }

  const hasPhone = decision.mapping.phone !== undefined;
  const isAnswered = decision.unanswered.length === 0;
  const ready = decision.declarations !== null && hasPhone && unreadable.length === 0;
  const quoted = (values: string[]) =>
    values.map((value) => t("contacts.columnQuoted", { header: value })).join(", ");

  return (
    <>
      <DialogHeader>
        {/* Keeps the longer French title off the close button. */}
        <DialogTitle className="max-sm:px-5">{t("contacts.csvColumnsTitle")}</DialogTitle>
      </DialogHeader>
      <ul className="divide-y divide-border">
        {columns.map((column) => (
          <ImportAnswerRow
            key={column.index}
            name={
              column.header === ""
                ? t("contacts.columnNoHeader", { number: column.index + 1 })
                : column.header
            }
            values={column.values}
            total={column.total}
            question={t("contacts.columnQuestion", { column: columnLabel(column, t) })}
            answer={column.answer}
            isMarked={isAnyRecognised}
            options={ANSWERS.map((value) => ({
              value,
              label: t(ANSWER_LABEL_KEYS[value]),
            }))}
            onAnswer={(answer) =>
              setColumns((current) => answerColumn(current, column.index, answer as ColumnAnswer))
            }
          >
            {column.index === flag &&
              (unreadable.length > 0 ? (
                <p role="alert" className="text-sm text-destructive">
                  {t("contacts.columnUnreadable", {
                    column: columnLabel(column, t),
                    values:
                      quoted(unreadable.slice(0, CONTACT_IMPORT_COLUMN_SAMPLE_LIMIT)) +
                      (unreadable.length > CONTACT_IMPORT_COLUMN_SAMPLE_LIMIT ? "…" : ""),
                    trueValues: FLAG_TRUE_SPELLINGS.join(", "),
                    falseValues: FLAG_FALSE_SPELLINGS.join(", "),
                  })}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">{t("contacts.doNotTextNote")}</p>
              ))}
          </ImportAnswerRow>
        ))}
      </ul>
      <SkipRestButton
        left={decision.unanswered.length}
        onSkip={() => setColumns((current) => answerRemaining(current, CONTACT_IMPORT_IGNORE))}
      />
      {decision.conflicts.map((conflict) => (
        <p key={conflict.field} role="alert" className="text-sm text-destructive">
          {t("contacts.columnsConflict", {
            columns: conflict.columns
              .map((column) => columnLabel(column, t))
              .join(t("contacts.joinAnd")),
            answer: t(ANSWER_LABEL_KEYS[conflict.field]),
          })}
        </p>
      ))}
      {(!isAnswered || (!hasPhone && decision.conflicts.length === 0)) && (
        <p className="text-sm text-muted-foreground">
          {t(isAnswered ? "contacts.gatePhone" : "contacts.gateAnswerEvery")}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onBack}>
          {t("common.back")}
        </Button>
        <Button disabled={!ready} onClick={() => setChecking(true)}>
          {t("contacts.previewAction")}
        </Button>
      </DialogFooter>
    </>
  );
}

function countsKey(skipped: number): MessageKey {
  if (skipped === 0) return "contacts.previewCounts";
  return skipped === 1 ? "contacts.previewCountsSkippedOne" : "contacts.previewCountsSkipped";
}

function PreviewStep({
  preview,
  ...confirm
}: {
  preview: PreviewRow[];
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onImport: (choices: ImportChoices) => void;
}) {
  const t = useT();
  const { ready, skipped } = summarizePreview(preview);
  // Who is left out or blocked first: the others only need a glance.
  const weight = (row: PreviewRow) => (row.status === "ready" ? 1 : 0) + (row.optedOut ? 0 : 1);
  const rows = preview.toSorted((a, b) => weight(a) - weight(b));
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("contacts.previewTitle")}</DialogTitle>
        <DialogDescription>
          {t(countsKey(skipped), {
            count: ready.toLocaleString(t.locale),
            skipped: skipped.toLocaleString(t.locale),
          })}
        </DialogDescription>
      </DialogHeader>
      <FoldedRows
        rows={rows.map((row) => {
          const isLeftOut = row.status !== "ready";
          const phone = row.phoneE164 ? formatPhone(row.phoneE164) : row.values.phone;
          return {
            key: String(row.rowNumber),
            title: row.resolvedName ?? (phone || t("contacts.importRow", { row: row.rowNumber })),
            detail: isLeftOut ? importReason(row.reason ?? "", t) : row.resolvedName && phone,
            state: isLeftOut ? (
              <WarnBadge>{t("contacts.importLeftOutOne")}</WarnBadge>
            ) : (
              row.optedOut && (
                <Badge variant="outline" className="border-destructive text-foreground">
                  {t("contacts.optedOut")}
                </Badge>
              )
            ),
          };
        })}
      />
      <ImportConfirm source="file" count={ready} {...confirm} />
    </>
  );
}
