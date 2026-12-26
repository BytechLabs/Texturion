"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useT } from "@/i18n/provider";

export interface FoldedRow {
  key: string;
  title: React.ReactNode;
  detail?: React.ReactNode;
  state?: React.ReactNode;
}

const FOLD_AFTER = 5;
const MOST_ROWS = 50;

/** Plain rows that show five until somebody asks for the rest. */
export function FoldedRows({
  rows,
  total = rows.length,
}: {
  rows: readonly FoldedRow[];
  /** How many there are, when that can be more than the rows. */
  total?: number;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const shown = rows.slice(0, showAll ? MOST_ROWS : FOLD_AFTER);
  const canUnfold = !showAll && rows.length > FOLD_AFTER;
  const more = (total - shown.length).toLocaleString(t.locale);
  return (
    <div className="text-sm">
      <ul className="divide-y divide-border">
        {shown.map((row) => (
          <li key={row.key} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1 break-words">
              <p>{row.title}</p>
              {row.detail && <p className="text-xs text-muted-foreground">{row.detail}</p>}
            </div>
            {row.state}
          </li>
        ))}
      </ul>
      {canUnfold && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="flex min-h-11 items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
        >
          {t("contacts.showMorePairs", { count: more })}
          <ChevronDown className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      )}
      {!canUnfold && total > shown.length && (
        <p className="py-2 text-muted-foreground">{t("contacts.andMore", { count: more })}</p>
      )}
    </div>
  );
}
