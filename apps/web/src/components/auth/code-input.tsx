"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * The digits of a code from an email or an authenticator app. The last one submits them.
 * It is one field, so a paste or the browser's own offer fills it, with a box drawn for
 * each digit. The box the next digit goes in is ringed.
 */
export function CodeInput({
  id,
  label,
  length,
  value,
  onValueChange,
  onComplete,
  invalid,
  disabled,
}: {
  id?: string;
  /** Read by a screen reader when no visible label points at `id`. */
  label?: string;
  length: number;
  value: string;
  onValueChange: (digits: string) => void;
  onComplete: (digits: string) => void;
  invalid: boolean;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isFocused, setIsFocused] = useState(false);

  // A refused code comes back selected, so typing the next one replaces it.
  useEffect(() => {
    if (disabled) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [disabled]);

  const next = Math.min(value.length, length - 1);
  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        aria-label={label}
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replaceAll(/\D/g, "").slice(0, length);
          onValueChange(digits);
          if (digits.length === length && digits !== value) onComplete(digits);
        }}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        // The browser offers the code from the notification or keychain with this.
        autoComplete="one-time-code"
        inputMode="numeric"
        aria-invalid={invalid || undefined}
        disabled={disabled}
        // 16px, so an iPhone doesn't zoom in on it.
        className="absolute inset-0 z-10 size-full cursor-text text-base opacity-0 disabled:cursor-not-allowed"
      />
      <div aria-hidden className={cn("flex gap-1.5", disabled && "opacity-50")}>
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            className={cn(
              "flex h-12 min-w-0 flex-1 items-center justify-center rounded-md border border-input bg-background text-lg font-medium tabular-nums",
              invalid && "border-destructive",
              isFocused && index === next && "border-ring ring-1 ring-ring",
            )}
          >
            {value[index]}
          </span>
        ))}
      </div>
    </div>
  );
}
