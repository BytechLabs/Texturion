"use client";

import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { keepEmail } from "@/lib/auth/kept-email";

/** The email field of the signed-out pages. What is typed follows them from one to the next. */
export function EmailInput({
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "type">) {
  return (
    <Input
      type="email"
      autoComplete="email"
      inputMode="email"
      placeholder="you@company.com"
      {...props}
      onChange={(event) => {
        keepEmail(event.target.value);
        onChange?.(event);
      }}
    />
  );
}
