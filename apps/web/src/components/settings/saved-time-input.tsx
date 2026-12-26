"use client";

import { useState } from "react";
import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";

/**
 * A time that saves itself when the reader leaves the field or presses Enter.
 *
 * Browsers report every digit typed into a time field as a change, so saving
 * on change would send 01:00 on the way to 10:00. A cleared field goes back to
 * the saved time: turning the setting off is its switch's job.
 */
export function SavedTimeInput({
  value,
  onSave,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "value" | "onChange"> & {
  /** "22:00" */
  value: string;
  onSave: (value: string) => void;
}) {
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  if (saved !== value) {
    setSaved(value);
    setDraft(value);
  }

  function save() {
    if (!draft) setDraft(value);
    else if (draft !== value) onSave(draft);
  }

  return (
    <Input
      {...props}
      type="time"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") save();
      }}
      className="w-36 tabular-nums"
    />
  );
}
