"use client";

import { useState } from "react";

import { SupportMessageForm } from "@/components/support/support-message-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/** Beside a notice about something that is stuck: tells us, without leaving the page. */
export function ReportProblemButton({ about, label }: { about: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
        </DialogHeader>
        <SupportMessageForm about={about} onSent={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
