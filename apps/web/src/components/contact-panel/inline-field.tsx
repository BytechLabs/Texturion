"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useUpdateContact } from '@/lib/api/contacts';
import type { ContactPatch } from '@/lib/api/contacts';
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";
import { cn } from "@/lib/utils";

/**
 * Inline auto-saving fields (G6): click-to-edit text, and a notes textarea
 * that debounce-saves via PATCH /v1/contacts/:id with a quiet "Saved"
 * indicator. Errors restore nothing silently — the value stays so the user
 * can retry, with a toast naming what happened (G10).
 */

export function InlineTextField({
  contactId,
  field,
  value,
  label,
  placeholder,
  className,
  wrap = false,
  asked = false,
  onAsked,
}: {
  contactId: string;
  field: "name" | "address";
  value: string | null;
  label: string;
  placeholder: string;
  /** Extra classes for both the read button and the edit input (e.g. the
   * hero name's larger type). Additive via cn(); color/size overrides win. */
  className?: string;
  /** Read view wraps to two lines instead of truncating — for values like an
   * address that lose their meaning when cut at a narrow drawer width. */
  wrap?: boolean;
  /** Somebody pressed "Add a name" elsewhere, so the field opens by itself. */
  asked?: boolean;
  onAsked?: () => void;
}) {
  const t = useT();
  const update = useUpdateContact(contactId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value ?? "");
  }, [value, editing]);
  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);
  useEffect(() => {
    if (!asked) return;
    setEditing(true);
    onAsked?.();
  }, [asked, onAsked]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === (value ?? "")) return;
    // Preserve exactly what was typed so a failed save can be recovered.
    const attempted = draft;
    const patch: ContactPatch = { [field]: trimmed === "" ? null : trimmed };
    update.mutate(patch, {
      onError: (error) => {
        // The save failed, and closing the editor reset the draft to the old
        // server value — restore the attempted text and re-open the editor so
        // the user can retry without retyping (the reset effect is gated on
        // !editing, so re-opening keeps their text).
        setDraft(attempted);
        setEditing(true);
        toast.error(
          error instanceof ApiError
            ? error.message
            : t(
                field === "name"
                  ? "contacts.saveNameFailed"
                  : "contacts.saveAddressFailed",
              ),
        );
      },
    });
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        // Fold the current value into the accessible name so a screen reader
        // announces it (a bare "Edit {label}" hid the value the button shows);
        // the button role already conveys the click-to-edit affordance.
        //
        // #228: the EMPTY case is the placeholder rather than a composed
        // `Add ${label.toLowerCase()}`. Lowercasing a translated label and
        // gluing it after a verb is a sentence no language builds the same way
        // — "Ajouter nom du client" is what that construction produces — and
        // the placeholder is already the same words, written by a translator.
        aria-label={
          value ? t("contacts.fieldValueAria", { label, value }) : placeholder
        }
        className={cn(
          "w-full rounded-md px-2 py-1 text-left text-sm transition-colors duration-150 ease-out hover:bg-app-hover",
          wrap ? "line-clamp-2 break-words" : "truncate",
          value ? "text-foreground" : "text-muted-foreground",
          className,
        )}
      >
        {value || placeholder}
      </button>
    );
  }

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          setDraft(value ?? "");
          setEditing(false);
        }
      }}
      aria-label={label}
      placeholder={placeholder}
      className={cn(
        "w-full rounded-md border border-input bg-transparent px-2 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
        className,
      )}
    />
  );
}

export function AutoSaveNotes({
  contactId,
  value,
}: {
  contactId: string;
  value: string | null;
}) {
  const t = useT();
  const update = useUpdateContact(contactId);
  const notes = useDebouncedAutosave({
    value: value ?? "",
    // Notes keep their spacing; only an all-blank note is cleared.
    normalize: (draft) => (draft.trim() === "" ? "" : draft),
    // The toast also reports a save sent as the panel closes.
    save: (next, was) =>
      update
        .mutateAsync({ notes: next === "" ? null : next, notes_was: was })
        .catch((error: unknown) => {
          toast.error(
            error instanceof ApiError
              ? error.message
              : t("contacts.saveNotesFailed"),
          );
          throw error;
        }),
  });
  const showStatus = notes.state === "saving" || notes.state === "saved";

  return (
    <div className="space-y-1">
      <textarea
        value={notes.draft}
        onChange={(e) => notes.setDraft(e.target.value)}
        onBlur={() => notes.onBlur()}
        rows={1}
        placeholder={t("contacts.notesPlaceholder")}
        aria-label={t("contacts.notesLabel")}
        // field-sizing-content (the shared ui/textarea idiom): the box grows
        // with the note instead of clipping it mid-word at a fixed height;
        // max-h keeps a runaway note scrollable, not panel-swallowing.
        className="field-sizing-content max-h-40 w-full resize-none overflow-y-auto rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm outline-none transition-colors placeholder:text-muted-foreground hover:border-input focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring"
      />
      <p
        aria-live="polite"
        className={cn(
          "h-4 text-right text-[11px] text-muted-foreground transition-opacity duration-150",
          showStatus ? "opacity-100" : "opacity-0",
        )}
      >
        {notes.state === "saving"
          ? t("common.saving")
          : (notes.state === "saved"
            ? t("common.saved")
            : "")}
      </p>
    </div>
  );
}
