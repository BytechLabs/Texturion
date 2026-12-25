"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { SettingsCard } from "./section";

/**
 * A key we can never show again. It stays on the page until the person says
 * they saved it: a toast would be gone before they reached the other app.
 */
export function ShownOnceCard({
  title,
  body,
  secret,
  copyLabel,
  copiedLabel,
  doneLabel,
  onDone,
}: {
  title: string;
  body: string;
  secret: string;
  copyLabel: string;
  copiedLabel: string;
  doneLabel: string;
  onDone: () => void;
}) {
  const [isCopied, setIsCopied] = useState(false);
  const CopyIcon = isCopied ? Check : Copy;

  return (
    <SettingsCard>
      <div className="space-y-4" role="status">
        <div className="space-y-1">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
        <code className="block break-all rounded-[var(--app-r-ctrl)] bg-muted px-3 py-2 font-mono text-xs">
          {secret}
        </code>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(secret).then(() => setIsCopied(true));
            }}
          >
            <CopyIcon className="size-4" aria-hidden />
            {isCopied ? copiedLabel : copyLabel}
          </Button>
          <Button type="button" variant="outline" onClick={onDone}>
            {doneLabel}
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}
