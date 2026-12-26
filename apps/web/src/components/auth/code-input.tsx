"use client";

import { useEffect, useRef } from "react";

import { Input } from "@/components/ui/input";

/** The digits of a code from an email or an authenticator app. The last one submits them. */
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

  // A refused code comes back selected, so typing the next one replaces it.
  useEffect(() => {
    if (!disabled) inputRef.current?.select();
  }, [disabled]);

  return (
    <Input
      ref={inputRef}
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => {
        const digits = event.target.value.replaceAll(/\D/g, "").slice(0, length);
        onValueChange(digits);
        if (digits.length === length && digits !== value) onComplete(digits);
      }}
      // The browser offers the code from the notification or keychain with this.
      autoComplete="one-time-code"
      inputMode="numeric"
      placeholder={"12345678".slice(0, length)}
      aria-invalid={invalid || undefined}
      disabled={disabled}
      className="text-center text-lg tracking-[0.4em]"
    />
  );
}
