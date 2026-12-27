"use client";

import {
  CONTACT_IMPORT_MAX_BYTES,
  CONTACT_IMPORT_MAX_ROWS,
  contactFileDelimiter,
  contactFileText,
  VCARD_IMPORT_MAX_BYTES,
  VCARD_IMPORT_MAX_CARDS,
} from "@loonext/shared";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { useImportContacts } from "@/lib/api/contacts";
import { useImportVCard } from "@/lib/api/contacts-vcard";
import { ApiError } from "@/lib/api/error";
import type { ImportResult } from "@/lib/api/types";
import {
  contactsPickerSupported,
  getContactsManager,
  mapPickedContacts,
  pickedContactsToCsv,
  PICKER_PROPERTIES,
} from "@/lib/contacts/contacts-picker";
import type { PickedRow } from "@/lib/contacts/contacts-picker";
import { csvRows, importColumns } from "@/lib/contacts/csv-import";
import type { CsvRow, ImportColumn, PreviewRow } from "@/lib/contacts/csv-import";
import { isVCard, readVCardProperties } from "@/lib/contacts/vcard-properties";
import type { VCardFile } from "@/lib/contacts/vcard-properties";

import { ImportCsvSteps } from "./import-csv-steps";
import { ImportCardsStep, ImportPickedStep } from "./import-people-steps";
import { ImportResultStep } from "./import-result";

/** What the result step needs from the file: who a row is, and the rows themselves. */
interface ReadFile {
  nameOf: (row: number) => string | undefined;
  rowWord: "contacts.importRow" | "contacts.importCard";
  preview?: PreviewRow[];
}

type Step =
  | { at: "choose" }
  | { at: "csv"; file: File; rows: CsvRow[]; columns: ImportColumn[] }
  | { at: "cards"; file: File; cards: VCardFile }
  | { at: "picked"; people: PickedRow[] }
  | { at: "done"; result: ImportResult; file: ReadFile };

const CHOOSE: Step = { at: "choose" };
/** The file as text, read the way the server reads it. */
const textOf = async (file: File) => contactFileText(new Uint8Array(await file.arrayBuffer()));
const megabytes = (bytes: number) => bytes / (1024 * 1024);

/**
 * Every way to bring people in (D20): a CSV or a vCard, told apart by the file, and
 * this phone's own contacts where the browser hands them over. The file is posted
 * as it was chosen, so what somebody answered is about what the server reads.
 */
export function ImportContactsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const csvImport = useImportContacts();
  const cardImport = useImportVCard();
  const pending = csvImport.isPending || cardImport.isPending;
  const [step, setStep] = useState<Step>(CHOOSE);
  const [error, setError] = useState<string | null>(null);

  function go(next: Step) {
    setError(null);
    setStep(next);
  }

  function close(next: boolean) {
    // #57: until the import answers, closing would lose who was left out.
    if (pending) return;
    if (!next) go(CHOOSE);
    onOpenChange(next);
  }

  async function readFile(file: File) {
    setError(null);
    try {
      const head = await file.slice(0, 64).text();
      await (isVCard(file.name, head) ? readCards(file) : readCsv(file));
    } catch {
      setError(t("contacts.importUnreadable"));
    }
  }

  async function readCards(file: File) {
    if (file.size > VCARD_IMPORT_MAX_BYTES) {
      setError(t("contacts.importTooBig", { size: megabytes(VCARD_IMPORT_MAX_BYTES) }));
      return;
    }
    const cards = readVCardProperties(await textOf(file));
    if (cards.cards === 0) setError(t("contacts.importUnreadable"));
    else if (cards.cards > VCARD_IMPORT_MAX_CARDS) setError(tooMany(VCARD_IMPORT_MAX_CARDS));
    else go({ at: "cards", file, cards });
  }

  async function readCsv(file: File) {
    if (file.size > CONTACT_IMPORT_MAX_BYTES) {
      setError(t("contacts.importTooBig", { size: megabytes(CONTACT_IMPORT_MAX_BYTES) }));
      return;
    }
    // Loaded when a file is chosen, so nobody else downloads it.
    const Papa = (await import("papaparse")).default;
    const text = await textOf(file);
    Papa.parse<string[]>(text, {
      delimiter: contactFileDelimiter(text),
      // The server names a row by its line in the file, so blank lines have to
      // reach `csvRows`, which drops them the way the server does.
      skipEmptyLines: false,
      complete: (parsed) => {
        const [header, ...rows] = csvRows(parsed.data);
        if (!header || rows.length === 0) setError(t("contacts.csvNeedsHeader"));
        else if (rows.length > CONTACT_IMPORT_MAX_ROWS) setError(tooMany(CONTACT_IMPORT_MAX_ROWS));
        else go({ at: "csv", file, rows, columns: importColumns(header.cells, rows) });
      },
    });
  }

  const tooMany = (count: number) =>
    t("contacts.importTooMany", { count: count.toLocaleString(t.locale) });

  /** Runs in the press itself: the browser refuses its contact picker anywhere else. */
  async function pickFromPhone() {
    setError(null);
    let picked;
    try {
      picked = await getContactsManager()?.select([...PICKER_PROPERTIES], { multiple: true });
    } catch {
      return; // Closed without choosing.
    }
    if (!picked) {
      setError(t("contacts.pickerUnavailable"));
      return;
    }
    if (picked.length === 0) return;
    const people = mapPickedContacts(picked);
    if (people.length === 0) setError(t("contacts.pickerNoNumbers"));
    else go({ at: "picked", people });
  }

  /** What to do once the server answers, the same for all three. */
  function whenDone(file: ReadFile) {
    setError(null);
    return {
      onSuccess: (result: ImportResult) => setStep({ at: "done", result, file }),
      onError: (cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : t("contacts.importFailed")),
    };
  }

  const shared = { pending, error, onBack: () => go(CHOOSE) };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        className="max-h-[85svh] overflow-y-auto"
        showCloseButton={!pending}
        // Only this step always has a sentence to be described by.
        {...(step.at !== "choose" && { "aria-describedby": undefined })}
      >
        {step.at === "choose" && (
          <ChooseStep
            error={error}
            onFile={(file) => void readFile(file)}
            onPick={() => void pickFromPhone()}
          />
        )}
        {step.at === "csv" && (
          <ImportCsvSteps
            rows={step.rows}
            columns={step.columns}
            onImport={(columns, preview, choices) => {
              const names = new Map(
                preview.map((row) => [row.rowNumber, row.resolvedName ?? row.values.phone]),
              );
              csvImport.mutate(
                { file: step.file, columns, ...choices },
                whenDone({
                  nameOf: (row) => names.get(row),
                  rowWord: "contacts.importRow",
                  preview,
                }),
              );
            }}
            {...shared}
          />
        )}
        {step.at === "cards" && (
          <ImportCardsStep
            file={step.cards}
            onImport={(properties, choices) =>
              cardImport.mutate(
                { file: step.file, properties, ...choices },
                whenDone({
                  nameOf: (row) => step.cards.names[row - 1],
                  rowWord: "contacts.importCard",
                }),
              )
            }
            {...shared}
          />
        )}
        {step.at === "picked" && (
          <ImportPickedStep
            people={step.people}
            onImport={({ consentAttested }) => {
              const { csv, columns } = pickedContactsToCsv(step.people);
              const file = new File([csv], "phone-contacts.csv", { type: "text/csv" });
              csvImport.mutate(
                { file, columns, consentAttested },
                // The first line of the file is its header.
                whenDone({
                  nameOf: (row) => step.people[row - 2]?.name || step.people[row - 2]?.phone,
                  rowWord: "contacts.importRow",
                }),
              );
            }}
            {...shared}
          />
        )}
        {step.at === "done" && (
          <ImportResultStep
            result={step.result}
            {...step.file}
            onDone={() => close(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChooseStep({
  error,
  onFile,
  onPick,
}: {
  error: string | null;
  onFile: (file: File) => void;
  onPick: () => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement | null>(null);
  // Asked after mounting: the server has no browser to ask.
  const [canPick, setCanPick] = useState(false);
  useEffect(() => setCanPick(contactsPickerSupported()), []);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("contacts.importContacts")}</DialogTitle>
        <DialogDescription>
          {t("contacts.importLimit", { count: CONTACT_IMPORT_MAX_ROWS.toLocaleString(t.locale) })}
        </DialogDescription>
      </DialogHeader>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept=".csv,.vcf,text/csv,text/vcard,text/x-vcard"
        className="hidden"
        aria-label={t("contacts.importChooseFile")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
      <DialogFooter>
        {canPick && (
          <Button variant="outline" onClick={onPick}>
            {t("contacts.importFromPhone")}
          </Button>
        )}
        <Button onClick={() => input.current?.click()}>{t("contacts.importChooseFile")}</Button>
      </DialogFooter>
    </>
  );
}
