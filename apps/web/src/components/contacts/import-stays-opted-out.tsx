"use client";

import { useT } from "@/i18n/provider";
import type { ImportResult } from "@/lib/api/types";
import { stayingOptedOut } from "@/lib/contacts/import-summary";
import { formatPhone } from "@/lib/format/phone";

import { FoldedRows } from "./folded-rows";

/**
 * #248: people who were imported and stay blocked, because they had asked to stop.
 * The consent statement isn't recorded for them, so somebody has to be told who
 * they are. Every import shows this, whatever the people came from.
 */
export function ImportStaysOptedOut({
  result,
  nameOf,
}: {
  result: ImportResult;
  /** What a row of the file is called here, when it says. */
  nameOf: (row: number) => string | undefined;
}) {
  const t = useT();
  const { count, rows } = stayingOptedOut(result);
  if (count === 0) return null;

  return (
    <section>
      <h3 className="text-sm font-medium">
        {count === 1
          ? t("contacts.staysOptedOutOne")
          : t("contacts.staysOptedOutMany", { count: count.toLocaleString(t.locale) })}
      </h3>
      <p className="text-sm text-muted-foreground">{t("contacts.askedToStop")}</p>
      <FoldedRows
        total={count}
        rows={rows.map(({ row, reason }) => ({
          key: `${row}-${reason}`,
          title: nameOf(row) || formatPhone(/\+\d+$/.exec(reason)?.[0] ?? reason),
        }))}
      />
    </section>
  );
}
