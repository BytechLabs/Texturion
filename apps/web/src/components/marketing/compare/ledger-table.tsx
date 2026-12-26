/* oxlint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role -- Stacked on a phone, the rows lose their table meaning in some browsers unless the roles are written out. */
import { cn } from "@/lib/utils";
import { compareUiCopy } from "@/i18n/marketing/compare-ui";
import type { MarketingLocale } from "@/i18n/marketing/footer";

/**
 * HONESTY LEDGER, columnar form (DESIGN-DIRECTION v4 §5.3): the mono table
 * treatment used as the centerpiece of every compare page and the "same crew,
 * priced elsewhere" table. Spline Sans Mono figures, Frost row striping, NO
 * rules (Law 10), per-cell sourced notes in ink-55 so the dating and sourcing
 * are structural, not a footnote a writer might forget.
 *
 * The Loonext column header is cobalt (the marketing voice), but the cells
 * never shout: emphasis is weight, not color, so the facts stay louder than
 * the styling. On a phone each row stacks: the line item, then every column's
 * name beside its value, so nothing scrolls sideways.
 *
 * Server component; it renders only what the page passes it, and every page's
 * data is dated and sourced at the call site.
 */

export interface LedgerCell {
  /** The figure or phrase in the cell, e.g. "$29 flat" or "Not published". */
  value: string;
  /** Per-cell source or assumption, small ink-55 text under the value. */
  note?: string;
}

export interface LedgerTableRow {
  /** The dimension being compared, e.g. "Monthly software". */
  label: string;
  /** One cell per column, in column order. */
  cells: (LedgerCell | string)[];
  /** Total rows render with the Frost well + semibold figures. */
  total?: boolean;
}

export interface LedgerColumn {
  label: string;
  /** Small line under the column label, e.g. "as of July 2026". */
  sub?: string;
  /** True marks the Loonext column (cobalt label). */
  highlight?: boolean;
}

function asCell(cell: LedgerCell | string): LedgerCell {
  return typeof cell === "string" ? { value: cell } : cell;
}

export function LedgerTable({
  columns,
  rows,
  caption,
  className,
  locale = "en",
}: {
  columns: LedgerColumn[];
  rows: LedgerTableRow[];
  /** sr-only <caption> naming the table for screen readers. */
  caption: string;
  className?: string;
  locale?: MarketingLocale;
}) {
  const copy = compareUiCopy(locale);
  return (
    <div className={cn("fr-card overflow-hidden", className)}>
      <table
        role="table"
        className="block w-full border-collapse text-left md:table"
      >
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
          <tr role="row">
            <th role="columnheader" scope="col" className="w-[22%] px-5 py-4">
              <span className="sr-only">{copy.lineItem}</span>
            </th>
            {columns.map((col) => (
              <th
                key={col.label}
                role="columnheader"
                scope="col"
                className="px-5 py-4 align-top"
              >
                <span
                  className={cn(
                    "font-body-mkt block text-[0.9375rem] font-semibold",
                    col.highlight
                      ? "text-[color:var(--fr-olive)]"
                      : "text-[color:var(--fr-ink)]",
                  )}
                >
                  {col.label}
                </span>
                {col.sub ? (
                  <span className="fr-eyebrow mt-1 block normal-case tracking-normal text-[color:var(--fr-ink-55)]">
                    {col.sub}
                  </span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block md:table-row-group">
          {rows.map((row, i) => (
            <tr
              key={row.label}
              role="row"
              className={cn(
                "block space-y-3 px-5 py-5 md:table-row",
                // Frost striping carries the separation; no rules (Law 10).
                row.total
                  ? "bg-[color:var(--fr-frost)]"
                  : i % 2 === 1 && "bg-[color:var(--fr-frost)]/60",
              )}
            >
              <th
                role="rowheader"
                scope="row"
                className={cn(
                  "font-body-mkt block text-left align-top text-[0.9375rem] font-semibold text-[color:var(--fr-ink)] md:table-cell md:px-5 md:py-4 md:text-[0.8125rem]",
                  !row.total &&
                    "md:font-medium md:text-[color:var(--fr-ink-55)]",
                )}
              >
                {row.label}
              </th>
              {row.cells.map((raw, j) => {
                const cell = asCell(raw);
                const column = columns[j];
                return (
                  <td
                    key={column?.label ?? cell.value}
                    role="cell"
                    className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 align-top md:table-cell md:px-5 md:py-4"
                  >
                    <span
                      aria-hidden
                      className="font-body-mkt text-[0.8125rem] leading-snug text-[color:var(--fr-ink-55)] md:hidden"
                    >
                      {column?.label}
                    </span>
                    <span className="block">
                      <span
                        className={cn(
                          "fr-mono-data block leading-snug text-[color:var(--fr-ink)]",
                          (row.total || column?.highlight) && "font-semibold",
                        )}
                      >
                        {cell.value}
                      </span>
                      {cell.note ? (
                        <span className="font-body-mkt mt-1 block text-[0.75rem] leading-snug text-[color:var(--fr-ink-55)]">
                          {cell.note}
                        </span>
                      ) : null}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
