import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";

/**
 * One setting inside a card: its name on the left, its control on the right,
 * and anything the setting opens (its times, its device) underneath. Rows stack
 * in a `divide-y divide-border-subtle` list.
 */
export function SettingRow({
  id,
  htmlFor,
  label,
  hint,
  control,
  children,
}: {
  /** Where the settings search scrolls to. */
  id?: string;
  /** The id of the control, so the name labels it. Left out when the control names itself. */
  htmlFor?: string;
  label: string;
  hint?: string;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div id={id} className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          {htmlFor ? (
            <Label htmlFor={htmlFor} className="text-sm font-medium">
              {label}
            </Label>
          ) : (
            <p className="text-sm font-medium">{label}</p>
          )}
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {control}
      </div>
      {children}
    </div>
  );
}
