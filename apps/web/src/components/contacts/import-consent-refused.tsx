"use client";

import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FoldedRows } from "@/components/contacts/folded-rows";
import { useT } from "@/i18n/provider";
import { csvDownloadBlob, triggerBlobDownload } from "@/lib/api/contacts-export";
import type { ImportResult } from "@/lib/api/types";
import {
  CONSENT_REFUSALS_FILENAME,
  consentRefusalsCsv,
  summarizeConsentRefusals,
} from "@/lib/contacts/import-summary";
import { formatPhone } from "@/lib/format/phone";

/**
 * #248 — the rows an import brought in but could not attest for.
 *
 * The server writes a workspace's consent statement onto a contact only where
 * there is no basis yet AND nothing standing forbids it, so a file that says
 * "everyone here agreed" over somebody who has already texted STOP has its
 * attestation refused for that person. They are imported; their block stands;
 * the claim is not recorded against them. Saying nothing about that would make
 * the attestation a record with a hole in it that nobody was told about, which
 * is worse than no record — the reason it exists is to be pointed at later.
 *
 * ONE component with no per-door props, rendered by all three import dialogs.
 * The API answers the CSV route and the .vcf route with the same three fields
 * precisely so no client has to branch on which door it came through; a
 * component that cannot branch is the client-side half of that. The doors have
 * already drifted once — the .vcf route shipped with no consent question at all
 * while the CSV route refused every import for want of one.
 */
export function ImportConsentRefused({ result }: { result: ImportResult }) {
  const t = useT();
  const refusals = summarizeConsentRefusals(result);
  // Nothing refused is the ordinary case, and it gets no chrome: a callout that
  // renders empty-but-present would teach people to skip the one that matters.
  if (refusals.count === 0) return null;

  return (
    <section>
      <h3 className="flex items-start gap-2 text-sm font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
        {t("contacts.consentNotRecorded", { count: refusals.count.toLocaleString(t.locale) })}
      </h3>
      <p className="mt-1 text-sm leading-snug text-muted-foreground">
        {t("contacts.consentRefusedNote")}
      </p>
      <div className="mt-1">
        <FoldedRows
          total={refusals.visible.length + refusals.hiddenCount}
          rows={refusals.visible.map(({ row, reason }) => ({
            key: `${row}-${reason}`,
            // The heading says why, so a row says who.
            title: formatPhone(/\+\d+$/.exec(reason)?.[0] ?? reason),
          }))}
        />
      </div>
      {/* Every refusal, not only the rows shown: this file is the one full
          answer that outlives the page. Not offered when there is no row to put
          in it. */}
      {(result.consent_refusals ?? []).length > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() =>
            triggerBlobDownload(
              csvDownloadBlob(consentRefusalsCsv(result.consent_refusals ?? [])),
              CONSENT_REFUSALS_FILENAME,
            )
          }
        >
          {t("contacts.downloadRefusedRows")}
        </Button>
      )}
    </section>
  );
}
