"use client";

import { numberAccessChoices, numberAccessLevelLabel } from "@loonext/shared";
import type { MemberRole, NumberAccessExplanation, NumberAccessLevel } from "@loonext/shared";

import { SimpleSelect } from "@/components/ui/simple-select";
import { sayWith, useT } from "@/i18n/provider";
import { formatPhone } from "@/lib/format/phone";

/** D237: every number, and what one person can do on it. */
export function NumberLevels({
  numbers,
  role,
  onChange,
}: {
  numbers: readonly NumberAccessExplanation[];
  role: MemberRole;
  onChange: (numberId: string, level: NumberAccessLevel) => void;
}) {
  const t = useT();
  const say = sayWith(t);
  const choices = numberAccessChoices(role);
  // Never by level, or a row would move away as it is changed.
  const rows = numbers.toSorted((a, b) => (a.number_e164 ?? "").localeCompare(b.number_e164 ?? ""));
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map((number) => {
        const digits = number.number_e164 ? formatPhone(number.number_e164) : t("settings.memberAccessUnnamedNumber");
        return (
          <li key={number.phone_number_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium break-words tabular-nums">{number.label ?? digits}</p>
              {number.label && <p className="text-sm text-muted-foreground tabular-nums">{digits}</p>}
            </div>
            <SimpleSelect
              // Somebody who can't write notes sees "Can read" either way.
              value={choices.includes(number.level) ? number.level : "text"}
              onValueChange={(level) => onChange(number.phone_number_id, level as NumberAccessLevel)}
              options={choices.map((level) => ({ value: level, label: numberAccessLevelLabel(level, say, role) }))}
              ariaLabel={number.label ? `${number.label}, ${digits}` : digits}
              className="w-auto max-w-full min-w-36"
            />
          </li>
        );
      })}
    </ul>
  );
}
