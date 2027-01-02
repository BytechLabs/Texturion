"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

import { LEAD_TONES } from "@/components/thread/lead-tone";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ReferencePicker } from "./reference-picker";
import { useReferenceTrigger } from "./use-reference-trigger";

const VALUE_CLASS =
  "w-full min-w-0 rounded-app-ctrl px-2 text-base text-app-ink md:text-sm outline-none transition-colors hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring";
const PRESS_CLASS = cn(VALUE_CLASS, "flex min-h-10 items-center gap-2 py-1.5 text-left md:min-h-9");

/** One fact about a task: an icon, the value you press to change it, and what else you can do with it. */
export function FieldRow({ icon: Icon, iconClass = "text-app-muted", action, wraps = false, late = false, children }: {
  icon: LucideIcon;
  iconClass?: string;
  action?: ReactNode;
  /** The action goes under the value where there is no room for both, so the value keeps its words whole. */
  wraps?: boolean;
  /** In the colour of everything late, as in the conversation. */
  late?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex items-start gap-x-3", wraps && "flex-wrap", late && cn(LEAD_TONES.late, "-mx-2 rounded-lg px-2"))}>
      <span className="flex h-10 w-5 shrink-0 md:h-9 items-center justify-center">
        <Icon className={cn("size-4", !late && iconClass)} strokeWidth={1.75} aria-hidden />
      </span>
      {/* The widest it gets beside its icon, so that a long name never lands under it. */}
      <div className={cn("min-w-0 flex-1", wraps && "max-w-[calc(100%-2rem)] basis-auto")}>{children}</div>
      {action && <div className="ml-auto flex h-10 shrink-0 items-center md:h-9">{action}</div>}
    </div>
  );
}

/** A value to read, for somebody who can't change it. */
export function FieldValue({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn("min-w-0 break-words px-2 py-2 text-base text-app-ink md:text-sm", className)}>{children}</p>;
}

export function FieldButton({ empty, className, ...props }: ComponentProps<"button"> & { empty?: boolean }) {
  return <button type="button" className={cn(PRESS_CLASS, empty && "text-app-muted", className)} {...props} />;
}

export function FieldLink({ empty, className, ...props }: ComponentProps<typeof Link> & { empty?: boolean }) {
  return <Link className={cn(PRESS_CLASS, empty && "text-app-muted", className)} {...props} />;
}

/** Offers something the task doesn't have yet. */
export function AddButton({ icon: Icon, children, ...props }: ComponentProps<typeof Button> & { icon: LucideIcon }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="px-2 text-app-muted" {...props}>
      <Icon strokeWidth={1.75} aria-hidden />
      {children}
    </Button>
  );
}

/** The same offer where it is the first thing to do about the task, so it looks pressable. */
export function PromptButton({ icon: Icon, href, children, ...props }: ComponentProps<typeof Button> & { icon: LucideIcon; href?: string }) {
  const words = (
    <>
      <Icon strokeWidth={1.75} aria-hidden />
      {children}
    </>
  );
  return href
    ? <Button asChild variant="outline" size="sm" {...props}><Link href={href}>{words}</Link></Button>
    : <Button type="button" variant="outline" size="sm" {...props}>{words}</Button>;
}

/** Text edited where it's shown. It saves when you leave it, and when the panel closes under it. */
export function FieldText({
  value,
  onCommit,
  multiline = false,
  references = false,
  className,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange" | "onBlur"> & {
  value: string;
  /** `was` is the text it was written over. */
  onCommit: (text: string, was: string) => void;
  /** Enter starts a new line rather than saving. */
  multiline?: boolean;
  /** `#` offers tasks and customers to refer to. */
  references?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const saved = useRef(value);
  const over = useRef<string>(undefined);
  // While rendering, since an effect would undo what somebody typed just before it ran.
  const [given, setGiven] = useState(value);
  if (given !== value) {
    setGiven(value);
    // A colleague's change doesn't replace words that are still being typed.
    if (draft === saved.current) {
      setDraft(value);
      saved.current = value;
    } else if (value === over.current) {
      // The last save didn't go through, so what is stored is the text before it again.
      saved.current = value;
    }
  }
  const commit = (text: string) => {
    const was = saved.current;
    if (text === was) return;
    over.current = was;
    saved.current = text;
    onCommit(text, was);
  };
  const saveDraft = useRef(() => {});
  saveDraft.current = () => commit(draft);
  useEffect(() => () => saveDraft.current(), []);
  const picker = useReferenceTrigger(() => draft, (text) => {
    setDraft(text);
    commit(text);
  });

  return (
    <div className="relative">
      {references && (
        <ReferencePicker open={picker.open} onOpenChange={(open) => picker.setOpen(open)} onPick={(text) => picker.onPick(text)}>
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 block h-0" />
        </ReferencePicker>
      )}
      <textarea
        rows={1}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (references) picker.onTyped(event.target.value, event.target.selectionStart ?? event.target.value.length);
        }}
        onBlur={() => {
          if (!picker.open) commit(draft);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || multiline) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        className={cn(VALUE_CLASS, "field-sizing-content block min-h-10 resize-none md:min-h-9 bg-transparent py-2 placeholder:text-app-muted", className)}
        {...props}
      />
    </div>
  );
}
