"use client";

import { useRef } from "react";

import { nextOptionIndex } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

export interface ChoiceCard<T extends string> {
  value: T;
  label: string;
  /** What choosing it means, one or two lines under the label. A line break starts a new one. */
  description?: string;
}

/**
 * #746: the one described choice. A stack of plain radio rows for a few options
 * that each have a consequence worth reading before choosing: who rings, what
 * happens after hours, who may use a number.
 *
 * One choice, so it is a radio group: arrow keys move and select, Home and End
 * jump, and one row is in the tab order (the chosen one, or the first when
 * nothing is chosen yet). Three or four words with no consequence are a
 * `SegmentedControl`; a longer list is a `SimpleSelect`.
 * With `onClear` the answer is optional: pressing the chosen row again takes it back.
 * *Applying: Chunking: the consequence is shown with the choice, not behind it.*
 */
export function ChoiceCards<T extends string>({
  value,
  options,
  onChange,
  onClear,
  ariaLabel,
  disabled = false,
  className,
}: {
  value: T | null;
  options: readonly ChoiceCard<T>[];
  onChange: (value: T) => void;
  onClear?: () => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const at = options.findIndex((option) => option.value === value);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const from = at === -1 ? 0 : at;
    const next = nextOptionIndex(event.key, from, options.length);
    if (next === from) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onChange(options[next].value);
  }

  return (
    <div
      role="radiogroup"
      tabIndex={-1}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      className={cn("-my-1", className)}
    >
      {options.map((option, index) => {
        const chosen = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen || (at === -1 && index === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => (chosen && onClear ? onClear() : onChange(option.value))}
            className="group flex min-h-11 w-full items-center gap-3 rounded-md py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors duration-150",
                chosen
                  ? "border-primary"
                  : "border-muted-foreground group-hover:border-foreground group-disabled:border-muted-foreground",
              )}
            >
              {chosen && <span className="size-2.5 rounded-full bg-primary" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{option.label}</span>
              {option.description && (
                <span className="mt-0.5 block text-sm whitespace-pre-line text-muted-foreground">
                  {option.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
