"use client";

import { useState } from "react";

import { SupportMessageForm } from "@/components/support/support-message-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Tells us about something that is stuck, without leaving the page. */
export function ReportProblemDialog({
  about,
  label,
  open,
  onOpenChange,
}: {
  about: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
        </DialogHeader>
        <SupportMessageForm about={about} onSent={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** The same behind a button, beside a notice. */
export function ReportProblemButton({ about, label }: { about: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ReportProblemDialog about={about} label={label} open={open} onOpenChange={setOpen} />
    </>
  );
}
