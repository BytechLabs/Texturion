"use client";

import { Button } from "@/components/ui/button";
import { DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { csvDownloadBlob, triggerBlobDownload } from "@/lib/api/contacts-export";
import type { ImportResult } from "@/lib/api/types";
import { skippedRowsCsv } from "@/lib/contacts/csv-import";
import type { PreviewRow } from "@/lib/contacts/csv-import";
import { importHeadline, importReason } from "@/lib/contacts/import-summary";

import { FoldedRows } from "./folded-rows";
import { ImportConsentRefused } from "./import-consent-refused";

/**
 * What an import did, in one line, then only what somebody has to look at. The
 * people whose consent couldn't be recorded come first: nobody expects those.
 */
export function ImportResultStep({
  result,
  nameOf,
  preview,
  onDone,
}: {
  result: ImportResult;
  /** What a row of the file is called here. */
  nameOf: (row: number) => string;
  /** The CSV's own rows, so the ones left out can be handed back. */
  preview?: PreviewRow[];
  onDone: () => void;
}) {
  const t = useT();
  const rowsOf = (list: ImportResult["errors"]) =>
    list.map(({ row, reason }, index) => ({
      key: `${index}`,
      title: nameOf(row),
      detail: importReason(reason, t),
    }));
  const warnings = result.detail_warnings ?? [];
  return (
    <>
      <DialogHeader>
        <DialogTitle>{importHeadline(result, t)}</DialogTitle>
      </DialogHeader>
      <ImportConsentRefused result={result} />
      {result.errors.length > 0 && (
        <section>
          <h3 className="text-sm font-medium">{t("contacts.importLeftOut")}</h3>
          <FoldedRows rows={rowsOf(result.errors)} />
          {preview && (
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() =>
                triggerBlobDownload(
                  // #587: with the byte-order mark, so a spreadsheet reads the accents.
                  csvDownloadBlob(skippedRowsCsv(result.errors, preview)),
                  "skipped-rows.csv",
                )
              }
            >
              {t("contacts.downloadSkippedRows")}
            </Button>
          )}
        </section>
      )}
      {warnings.length > 0 && (
        <section>
          <h3 className="text-sm font-medium">{t("contacts.importDetailWarnings")}</h3>
          <FoldedRows rows={rowsOf(warnings)} />
        </section>
      )}
      <DialogFooter>
        <Button onClick={onDone}>{t("contacts.done")}</Button>
      </DialogFooter>
    </>
  );
}
