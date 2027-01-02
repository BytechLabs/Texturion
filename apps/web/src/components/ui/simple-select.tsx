"use client";

import type { KeyboardEvent, MouseEvent, ReactNode, Ref } from "react";
import { CopyablePhoneNumber, useCopyPhoneNumber } from "@/components/ui/copyable-phone-number";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type SimpleSelectOption = {
  value: string;
  label: string;
  /** One line under the label in the open list. Never shown in the closed field. */
  description?: string;
  disabled?: boolean;
  copyValue?: string | null;
  leading?: ReactNode;
  trailing?: ReactNode;
};

function optionLabel(option: SimpleSelectOption | undefined) {
  if (!option) return undefined;
  if (!option.leading && !option.trailing) return <span className="truncate">{option.label}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {option.leading}
      <span className="truncate">{option.label}</span>
      {option.trailing}
    </span>
  );
}

/**
 * #746: the one simple select, for a short list of single choices.
 *
 * The closed field shows the chosen label and nothing else. An option's
 * description is drawn in the open list only. A value that is not in `options`
 * (an unanswered column, a stored value older than the list) shows the
 * `placeholder`. `data-value` on the field and on every option is the stable
 * handle for tests and end-to-end drivers, which cannot read a Radix select
 * the way they read a platform one.
 *
 * Over about eight options, or a list people search by typing (time zones,
 * countries, teammates), use `SearchablePicker`. A few options with
 * consequences each use `ChoiceCards`.
 */
export function SimpleSelect({
  ref,
  value,
  onValueChange,
  options,
  id,
  ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  placeholder,
  disabled,
  size,
  className,
  contentClassName,
  wraps = false,
  copyButton = true,
}: {
  ref?: Ref<HTMLButtonElement>;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SimpleSelectOption[];
  id?: string;
  ariaLabel?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "default";
  className?: string;
  contentClassName?: string;
  /** The chosen words may take a second line, where their end says what matters. */
  wraps?: boolean;
  /** False where a copy sign beside the field would crowd it. A right click or a hold still copies. */
  copyButton?: boolean;
}) {
  const chosen = options.find((option) => option.value === value);
  const copyPhoneNumber = useCopyPhoneNumber();

  function copyOption(event: MouseEvent | KeyboardEvent, number?: string | null) {
    if (!number) return;
    event.preventDefault();
    event.stopPropagation();
    void copyPhoneNumber(number);
  }

  function copyShortcut(event: KeyboardEvent, number?: string | null) {
    if ((event.metaKey || event.ctrlKey) && (event.key === "c" || event.key === "C")) copyOption(event, number);
  }

  const select = (
    <Select
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      <SelectTrigger
        ref={ref}
        id={id}
        size={size}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        data-value={value}
        className={cn(className ?? "w-full", wraps && "h-auto! min-h-9 text-left whitespace-normal")}
        onContextMenu={(event) => copyOption(event, chosen?.copyValue)}
        onKeyDown={(event) => copyShortcut(event, chosen?.copyValue)}
      >
        <SelectValue placeholder={placeholder}>{wraps ? chosen?.label : optionLabel(chosen)}</SelectValue>
      </SelectTrigger>
      <SelectContent
        className={contentClassName ?? "max-w-[min(22rem,calc(100vw-2rem))]"}
      >
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            description={option.description}
            disabled={option.disabled}
            data-value={option.value}
            onContextMenu={(event) => copyOption(event, option.copyValue)}
            onKeyDown={(event) => copyShortcut(event, option.copyValue)}
          >
            {optionLabel(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  if (!chosen?.copyValue || !copyButton) return select;
  return (
    <div className="flex items-center gap-2">
      {select}
      <CopyablePhoneNumber number={chosen.copyValue} iconOnly />
    </div>
  );
}
