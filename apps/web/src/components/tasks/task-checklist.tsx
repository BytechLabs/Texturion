"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { sendEach } from "@/lib/api/send-each";
import { useChangeChecklist } from "@/lib/api/tasks";
import type { ChecklistChange } from "@/lib/api/tasks";
import type { ChecklistLine, TaskDetail } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { FieldText } from "./field-row";

const LINE_MAX_LENGTH = 200;

/** D236: what there is to do on the task, ticked off here. On a repeating task the lines come back every time. */
export function TaskChecklist({ task, readOnly = false }: { task: Pick<TaskDetail, "id" | "checklist">; readOnly?: boolean }) {
  const t = useT();
  const headingId = useId();
  const change = useChangeChecklist(task.id);
  const { checklist: lines = [] } = task;

  const send = (next: ChecklistChange) =>
    sendEach(change, next, {
      onError: (error) => {
        const isFull = error instanceof ApiError && error.code === "conflict";
        toast.error(t(isFull ? "apiRefusals.checklistFull" : "tasks.updateFailed"));
      },
    });
  const remove = (line: ChecklistLine, at: number) => {
    send({ remove: line.id });
    undoableToast({
      message: t("tasks.checklistRemoved"),
      undoLabel: t("thread.undo"),
      onUndo: () => send({ add: [line], at }),
    });
  };

  return (
    <section aria-labelledby={headingId} className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-sm font-semibold text-app-ink">{t("tasks.checklist")}</h2>
        {lines.length > 0 && (
          <p className="text-[13px] tabular-nums text-app-muted">
            {t("tasks.checklistProgress", { done: lines.filter((line) => line.done).length, total: lines.length })}
          </p>
        )}
      </div>
      <ul>
        {lines.map((line, index) => (
          <li key={line.id} className="group flex items-start gap-1">
            <span className="flex h-10 w-6 shrink-0 items-center md:h-9">
              <Checkbox
                checked={line.done}
                disabled={readOnly}
                aria-label={line.text}
                onCheckedChange={(checked) => send({ id: line.id, done: checked === true })}
              />
            </span>
            {readOnly ? (
              <p className={cn("min-w-0 flex-1 break-words px-2 py-2 text-base md:text-sm", line.done && "text-app-muted line-through")}>{line.text}</p>
            ) : (
              <>
                <div className="min-w-0 flex-1">
                  <FieldText
                    value={line.text}
                    maxLength={LINE_MAX_LENGTH}
                    aria-label={line.text}
                    className={cn(line.done && "text-app-muted line-through")}
                    onCommit={(typed) => {
                      const text = typed.trim();
                      if (text === "") remove(line, index);
                      else send({ id: line.id, text });
                    }}
                  />
                </div>
                {/* Only beside the line being written or pointed at. It keeps its place, so nothing moves. */}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="invisible shrink-0 text-app-muted group-focus-within:visible group-hover:visible md:mt-0.5"
                  // The line keeps the cursor, so the press is not lost as this leaves.
                  onMouseDown={(event) => event.preventDefault()}
                  aria-label={t("tasks.checklistRemove", { item: line.text })}
                  onClick={() => remove(line, index)}
                >
                  <X strokeWidth={1.75} aria-hidden />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && <NewLine focused={lines.length === 0} onAdd={(add) => send({ add })} />}
    </section>
  );
}

/** Enter adds a line and waits for the next one. A pasted list becomes one line each. */
function NewLine({ focused, onAdd }: { focused: boolean; onAdd: (lines: ChecklistLine[]) => void }) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const add = (typed: string) => {
    setDraft("");
    const lines = typed
      .split("\n")
      .map((text) => text.trim().slice(0, LINE_MAX_LENGTH))
      .filter((text) => text !== "");
    if (lines.length > 0) onAdd(lines.map((text) => ({ id: crypto.randomUUID(), text, done: false })));
  };
  // Closing the task keeps a line still being written.
  const keep = useRef(() => {});
  keep.current = () => add(draft);
  useEffect(() => () => keep.current(), []);
  // An empty list is only here because somebody pressed Checklist to write in it.
  const field = useRef<HTMLTextAreaElement>(null);
  const startsHere = useRef(focused);
  useEffect(() => {
    if (startsHere.current) field.current?.focus();
  }, []);
  return (
    <label className="flex items-start gap-1">
      <span className="flex h-10 w-6 shrink-0 items-center text-app-muted md:h-9">
        <Plus className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <textarea
      rows={1}
      ref={field}
      value={draft}
      enterKeyHint="enter"
      aria-label={t("tasks.checklistAdd")}
      placeholder={t("tasks.checklistAdd")}
      onChange={(event) => {
        if (event.target.value.includes("\n")) add(event.target.value);
        else setDraft(event.target.value);
      }}
      onBlur={() => add(draft)}
      className="block min-h-10 min-w-0 flex-1 resize-none rounded-app-ctrl bg-transparent field-sizing-content px-2 py-2 text-base text-app-ink outline-none transition-colors placeholder:text-app-muted hover:bg-app-paper focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 md:text-sm"
      />
    </label>
  );
}
