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
import { ImportStaysOptedOut } from "./import-stays-opted-out";

/**
 * What an import did, in one line, then only what somebody has to look at.
 */
export function ImportResultStep({
  result,
  nameOf,
  rowWord,
  preview,
  onDone,
}: {
  result: ImportResult;
  /** What a row of the file is called here, when it says. */
  nameOf: (row: number) => string | undefined;
  rowWord: "contacts.importRow" | "contacts.importCard";
  /** The CSV's own rows, so the ones left out can be handed back. */
  preview?: PreviewRow[];
  onDone: () => void;
}) {
  const t = useT();
  const rowsOf = (list: ImportResult["errors"]) =>
    list.map(({ row, reason }, index) => ({
      key: `${index}`,
      title: nameOf(row) || t(rowWord, { row }),
      detail: importReason(reason, t),
    }));
  const warnings = result.detail_warnings ?? [];
  return (
    <>
      <DialogHeader>
        <DialogTitle>{importHeadline(result, t)}</DialogTitle>
      </DialogHeader>
      <ImportStaysOptedOut result={result} nameOf={nameOf} />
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
                  "left-out.csv",
                )
              }
            >
              {t("contacts.downloadLeftOut")}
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
      <DialogFooter isPinned>
        <Button onClick={onDone}>{t("contacts.done")}</Button>
      </DialogFooter>
    </>
  );
}
