"use client";

import { FileUp, ScanSearch } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { useImportVCard } from "@/lib/api/contacts-vcard";
import { ApiError } from "@/lib/api/error";
import type { ImportResult } from "@/lib/api/types";
import { answerProperty, ignoreRemainingProperties, propertyDeclarations, readVCardProperties } from '@/lib/contacts/vcard-properties';
import type { VCardProperty } from '@/lib/contacts/vcard-properties';
import {
  canImportVCardProperty,
  CONTACT_IMPORT_IGNORE,
  CONTACT_IMPORT_SHOW_FEWER_VALUES_KEY,
  contactImportHiddenValuesLabel,
  contactImportShowAllValuesLabel,
  contactImportValueCeilingNote,
  VCARD_IMPORT_MAX_BYTES,
} from '@loonext/shared';
import type { VCardPropertyAction } from '@loonext/shared';

import { ImportConsentCheck } from "./import-consent-check";
import { ImportSummaryView } from "./import-summary-view";

/** The server's own ceiling, printed rather than a second copy of it. */
const MAX_SIZE_LABEL = `${VCARD_IMPORT_MAX_BYTES / (1024 * 1024)} MB`;

/** The empty option's value. Not a valid answer, so it cannot be posted. */
const UNANSWERED = "";

/**
 * vCard (.vcf) import dialog (D20 §3.2). Pick a file → answer for anything on
 * the cards we don't read → POST /v1/contacts/import-vcard → the shared
 * { imported, updated, skipped, errors } summary. The server is the
 * authoritative parser (vCard 3.0 + 4.0, E.164 normalization, dedupe), so the
 * cards themselves are not re-implemented here. Owner/admin only — the parent
 * gates rendering on role.
 *
 * #248 round 3 added the middle step, because this door had no gate of any
 * kind. `CATEGORIES:DNC` and a `NOTE` reading "DO NOT CONTACT - asked us to
 * stop" are the only two places the format lets a card say do-not-text, they
 * are what Apple and Google actually export, and both were dropped without a
 * word while the file's consent attestation was written over the top.
 *
 * READ HERE, NOT LEARNED FROM THE REFUSAL. The server names the properties it
 * is missing, so the shortest path to a 200 would be: post, read the names out
 * of the 422, post them back — two round trips and no human, which is what
 * round two actually shipped. This dialog has the file in its hands, so it
 * reads it, asks, and posts a complete declaration the first time.
 */
export function VCardImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const importVCard = useImportVCard();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  // Asked BEFORE the picker, unlike the CSV wizard, because a .vcf has no
  // preview of rows to ask over. Cleared by reset(), so "Import another" asks
  // again about the next file.
  const [consentAttested, setConsentAttested] = useState(false);
  const [replaceExistingDetails, setReplaceExistingDetails] = useState(false);
  // The chosen file, held while its properties are being answered for. The
  // bytes posted are the bytes chosen: the declaration describes the file the
  // server will parse, or it describes nothing.
  const [pending, setPending] = useState<{ file: File; cards: number } | null>(
    null,
  );
  const [properties, setProperties] = useState<VCardProperty[]>([]);
  // Which properties have been asked to show every value they carry. Keyed by
  // name rather than held per row, because the rows are a `map` over state and a
  // row that owns its own expansion would lose it whenever the list re-sorted.
  const [showAll, setShowAll] = useState<ReadonlySet<string>>(new Set());

  function reset() {
    setFileName("");
    setUploadError(null);
    setResult(null);
    setConsentAttested(false);
    setReplaceExistingDetails(false);
    setPending(null);
    setProperties([]);
    importVCard.reset();
  }

  function close(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  function send(file: File, declared: ReturnType<typeof propertyDeclarations>) {
    if (declared === null) return;
    importVCard.mutate(
      { file, consentAttested, replaceExistingDetails, properties: declared },
      {
        onSuccess: (summary) => setResult(summary),
        onError: (cause) =>
          setUploadError(
            cause instanceof ApiError
              ? cause.message
              : t("contacts.importFailed"),
          ),
      },
    );
  }

  async function handleFile(file: File) {
    setUploadError(null);
    setResult(null);
    if (file.size > VCARD_IMPORT_MAX_BYTES) {
      setUploadError(t("contacts.vcardTooBig", { size: MAX_SIZE_LABEL }));
      return;
    }
    setFileName(file.name);
    const read = readVCardProperties(await file.text());
    setPending({ file, cards: read.cards });
    setProperties(read.properties);
    // A file carrying nothing we don't already read has nothing to ask about,
    // and a question with no content is the kind of gate people learn to click
    // through. The declaration is still complete: an empty list of unread
    // properties is completely answered.
    if (read.properties.length === 0) send(file, []);
  }

  const declarations = propertyDeclarations(properties);
  const unanswered = properties.filter((row) => row.answer === null);
  // Progressive disclosure: only a file that actually carries a parameter needs
  // the sentence explaining what `TEL;TYPE` is, and the rule is otherwise one
  // more piece of format trivia between somebody and their contacts. It is a
  // common file rather than a rare one, though, which is why it gets a sentence
  // instead of leaving the person to work out why we are asking about a
  // semicolon.
  const hasParameter = properties.some((row) => row.property.includes(";"));
  const reviewing =
    result === null && pending !== null && properties.length > 0;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        {result ? (
          <>
            <ImportSummaryView
              result={result}
              errorsHeading={t("contacts.vcardErrorsHeading")}
              renderError={(error) => (
                <>
                  <span className="tabular-nums text-muted-foreground">
                    {t("contacts.vcardCardRow", { row: error.row })}
                  </span>{" "}
                  {error.reason}
                </>
              )}
            />
            <DialogFooter>
              <Button variant="outline" onClick={reset}>
                {t("contacts.importAnother")}
              </Button>
              <Button onClick={() => close(false)}>{t("contacts.done")}</Button>
            </DialogFooter>
          </>
        ) : (reviewing && pending ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("contacts.vcardCardsTitle")}</DialogTitle>
              <DialogDescription>
                {t("contacts.vcardCardsCount", {
                  file: fileName,
                  cards: pending.cards.toLocaleString(t.locale),
                })}{" "}
                {properties.length === 1
                  ? t("contacts.vcardUnreadOne")
                  : t("contacts.vcardUnreadMany", {
                      count: properties.length,
                    })}{" "}
                {t("contacts.vcardNoGuess")}
              </DialogDescription>
            </DialogHeader>
            {hasParameter && (
              <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                {t("contacts.vcardParameterNote")}
              </p>
            )}
            <ul className="space-y-2">
              {properties.map((row) => {
                const id = `vcard-property-${row.property}`;
                return (
                  <li
                    key={row.property}
                    className="rounded-md border bg-background/60 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0 flex-1 basis-48 space-y-1">
                        <p className="font-mono text-sm leading-snug font-medium">
                          {row.property}
                        </p>
                        <p className="text-xs leading-snug text-muted-foreground">
                          {/* The values, loudest thing in the row after the
                              name. A person who cannot see "DNC" cannot skip
                              it knowingly, and then the click is theatre. */}
                          {row.total === 0 ? (
                            t("contacts.vcardPropertyEmpty", {
                              cards: row.cards.toLocaleString(t.locale),
                            })
                          ) : (
                            <>
                              {t("contacts.vcardPropertyOn", {
                                cards: row.cards.toLocaleString(t.locale),
                                total: pending.cards.toLocaleString(t.locale),
                              })}{" "}
                              <span className="font-medium break-words text-foreground">
                                {(showAll.has(row.property)
                                  ? row.values
                                  : row.samples
                                )
                                  .map((value) => `“${value}”`)
                                  .join(", ")}
                              </span>
                              {!showAll.has(row.property) &&
                                row.total > row.samples.length && (
                                  <>
                                    ,{" "}
                                    <button
                                      type="button"
                                      aria-expanded={false}
                                      aria-label={contactImportShowAllValuesLabel(
                                        row.total,
                                        t,
                                      )}
                                      onClick={() =>
                                        setShowAll(
                                          (current) =>
                                            new Set(current).add(row.property),
                                        )
                                      }
                                      className="rounded underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                    >
                                      {contactImportHiddenValuesLabel(
                                        row.total - row.samples.length,
                                        t,
                                      )}
                                    </button>
                                  </>
                                )}
                              .
                            </>
                          )}
                        </p>
                        {showAll.has(row.property) && (
                          <>
                            {row.total > row.values.length && (
                              <p className="text-xs leading-snug text-muted-foreground">
                                {contactImportValueCeilingNote(
                                  row.values.length,
                                  row.total,
                                  t,
                                )}
                              </p>
                            )}
                            <button
                              type="button"
                              aria-expanded
                              onClick={() =>
                                setShowAll((current) => {
                                  const next = new Set(current);
                                  next.delete(row.property);
                                  return next;
                                })
                              }
                              className="rounded text-xs underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              {t(CONTACT_IMPORT_SHOW_FEWER_VALUES_KEY)}
                            </button>
                          </>
                        )}
                      </div>
                      <div className="w-full sm:w-52">
                        <SimpleSelect
                          id={id}
                          ariaLabel={t("contacts.vcardPropertyQuestion", {
                            property: row.property,
                          })}
                          value={row.answer ?? UNANSWERED}
                          onValueChange={(next) =>
                            setProperties((current) =>
                              answerProperty(
                                current,
                                row.property,
                                next as VCardPropertyAction,
                              ),
                            )
                          }
                          placeholder={t("contacts.chooseWhatThisIs")}
                          options={[
                            {
                              value: CONTACT_IMPORT_IGNORE,
                              label: t("contacts.vcardSkipIt"),
                            },
                            {
                              value: "opted_out",
                              label: t("contacts.vcardNeverText"),
                            },
                            ...(canImportVCardProperty(row.property)
                              ? [{ value: "import", label: t("contacts.vcardImportDetail") }]
                              : []),
                          ]}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {unanswered.length > 0 && (
              <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3">
                <ScanSearch
                  className="mt-0.5 size-5 shrink-0 text-warning"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm leading-snug text-muted-foreground">
                    {unanswered.length === 1
                      ? t("contacts.vcardUnansweredOne")
                      : t("contacts.vcardUnansweredMany", {
                          count: unanswered.length,
                        })}{" "}
                    {t("contacts.vcardUnansweredTail")}
                  </p>
                  {/* Under the list, as on the CSV wizard, and for the same
                      reason: this is only an informed click while every
                      property and its values are on screen. `ignore` only —
                      blocking every card in the file is a thing to do on
                      purpose, one property at a time. */}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setProperties((current) =>
                        ignoreRemainingProperties(current),
                      )
                    }
                  >
                    {t(
                      unanswered.length === 1
                        ? "contacts.vcardIgnoreOne"
                        : "contacts.ignoreAllMany",
                    )}
                  </Button>
                </div>
              </div>
            )}
            {uploadError && (
              <p role="alert" className="text-sm text-destructive">
                {uploadError}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={reset}>
                {t("common.back")}
              </Button>
              <Button
                disabled={declarations === null || importVCard.isPending}
                onClick={() => send(pending.file, declarations)}
              >
                {importVCard.isPending
                  ? t("contacts.importing")
                  : t("contacts.vcardImportCards", {
                      count: pending.cards.toLocaleString(t.locale),
                    })}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("contacts.vcardTitle")}</DialogTitle>
              <DialogDescription>{t("contacts.vcardBlurb")}</DialogDescription>
            </DialogHeader>
            <ImportConsentCheck
              source="file"
              checked={consentAttested}
              disabled={importVCard.isPending}
              onCheckedChange={setConsentAttested}
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={replaceExistingDetails}
                disabled={importVCard.isPending}
                onCheckedChange={(checked) => setReplaceExistingDetails(checked === true)}
              />
              {t("contacts.replaceExistingDetails")}
            </label>
            {/* Disabled until attested. A file with nothing unread imports the
                moment it is chosen, so the question has to be answered before
                the picker opens or it cannot be answered at all. */}
            <button
              type="button"
              disabled={!consentAttested || importVCard.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-8 text-sm text-muted-foreground transition-colors duration-150 ease-out hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
            >
              <FileUp className="size-6" strokeWidth={1.75} aria-hidden />
              {importVCard.isPending
                ? t("contacts.vcardImportingFile", { file: fileName })
                : t("contacts.vcardChooseFile")}
              <span className="text-xs">
                {t("contacts.vcardUpTo", { size: MAX_SIZE_LABEL })}
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vcf,text/vcard,text/x-vcard"
              className="sr-only"
              aria-label={t("contacts.vcardFileInput")}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
                event.target.value = "";
              }}
            />
            {uploadError && (
              <p role="alert" className="text-sm text-destructive">
                {uploadError}
              </p>
            )}
          </>
        ))}
      </DialogContent>
    </Dialog>
  );
}
