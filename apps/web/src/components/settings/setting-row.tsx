import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";

/**
 * One setting inside a card: its name on the left, its control on the right,
 * and anything the setting opens (its times, its device) underneath. Rows stack
 * in a `divide-y divide-border-subtle` list.
 */
export function SettingRow({
  htmlFor,
  label,
  hint,
  control,
  children,
}: {
  /** The id of `control`, so the name labels it. */
  htmlFor: string;
  label: string;
  hint?: string;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <Label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </Label>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {control}
      </div>
      {children}
    </div>
  );
}
