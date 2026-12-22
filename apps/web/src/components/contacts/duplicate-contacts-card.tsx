"use client";

import { Merge, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { undoableToast } from "@/components/ui/optimistic-undo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { choiceSurface, SelectDot } from "@/components/ui/select-dot";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useDuplicateContacts, useMergeContacts, useUnmergeContact } from '@/lib/api/contacts';
import type { DuplicatePair } from '@/lib/api/contacts';
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

/**
 * #246 — the duplicates this workspace has, offered rather than hunted for.
 *
 * # Why it sits on the contacts page and not behind its own route
 *
 * "The workspace can find its likely duplicates without knowing they exist."
 * Somebody who does not know they have duplicates will not navigate to a page
 * about them. The card appears above the table only when there is something to
 * act on, which makes it a finding rather than a feature.
 *
 * *Applying: Meaningful Highlights & Context — the pair IS the insight, so it
 * is stated in one line each with the reason attached. Zen of Clarity — no
 * card at all when there is nothing to merge.*
 */
export function DuplicateContactsCard({ canMerge }: { canMerge: boolean }) {
  const t = useT();
  const duplicates = useDuplicateContacts();
  const [merging, setMerging] = useState<DuplicatePair | null>(null);

  const pairs = duplicates.data?.data ?? [];
  // No skeleton and no empty state: a workspace with no duplicates should see
  // its contacts page exactly as it always did.
  if (pairs.length === 0) return null;

  return (
    <>
      <section className="rounded-lg border bg-card">
        <div className="flex items-start gap-2.5 border-b border-border-subtle px-4 py-3 sm:px-5">
          <Users aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold">
              {pairs.length === 1
                ? t("contacts.duplicatesOnePair")
                : t("contacts.duplicatesManyPairs", { count: pairs.length })}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("contacts.duplicatesBlurb")}
            </p>
          </div>
        </div>
        <ul className="divide-y divide-border">
          {pairs.map((pair) => (
            <li
              key={`${pair.contact_a}:${pair.contact_b}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate">
                  {describe(pair.name_a, pair.phone_a)}
                  <CopyablePhoneNumber number={pair.phone_a} iconOnly className="mx-1" />
                  <span className="text-muted-foreground">
                    {t("contacts.duplicateAnd")}
                  </span>
                  {describe(pair.name_b, pair.phone_b)}
                  <CopyablePhoneNumber number={pair.phone_b} iconOnly className="mx-1" />
                </p>
                {/* The reason, in the words the server used. A suggestion
                    somebody cannot verify is one they learn to dismiss. */}
                <p className="text-xs text-muted-foreground">{pair.reason}</p>
              </div>
              {canMerge && (
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setMerging(pair)}
                >
                  <Merge className="size-3.5" strokeWidth={1.75} aria-hidden />
                  {t("contacts.merge")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <MergeDialog pair={merging} onClose={() => setMerging(null)} />
    </>
  );
}

/** A contact as somebody recognises it: the name if there is one, else the number. */
function describe(name: string | null, phone: string): string {
  const trimmed = name?.trim();
  return trimmed ? `${trimmed} (${formatPhone(phone)})` : formatPhone(phone);
}

/**
 * # Ethical Friction, and which direction the dialog states
 *
 * A merge moves somebody's whole history under a different record. The undo
 * restores the second contact, but NOT which thread came from which — so this
 * says out loud what survives and what does not, and it names the direction in
 * the way people get backwards ("merge A into B" is ambiguous to almost
 * everyone).
 *
 * The customer keeps both numbers either way, which is the fact that makes the
 * decision safe and the one most likely to be assumed wrong.
 */
export function MergeDialog({
  pair,
  onClose,
}: {
  pair: DuplicatePair | null;
  onClose: () => void;
}) {
  const t = useT();
  const merge = useMergeContacts();
  const unmerge = useUnmergeContact();
  const [keepFirst, setKeepFirst] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (pair === null) return null;

  const survivor = keepFirst
    ? { id: pair.contact_a, name: pair.name_a, phone: pair.phone_a }
    : { id: pair.contact_b, name: pair.name_b, phone: pair.phone_b };
  const folded = keepFirst
    ? { id: pair.contact_b, name: pair.name_b, phone: pair.phone_b }
    : { id: pair.contact_a, name: pair.name_a, phone: pair.phone_a };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("contacts.mergeTitle")}</DialogTitle>
          <DialogDescription>{t("contacts.mergeBlurb")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              {t("contacts.mergeWhichToKeep")}
            </legend>
            {[true, false].map((first) => {
              const option = first
                ? { name: pair.name_a, phone: pair.phone_a }
                : { name: pair.name_b, phone: pair.phone_b };
              return (
                <div
                  key={String(first)}
                  className={cn(
                    "relative flex items-center gap-2 rounded-md border pr-2 text-sm transition-colors has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring",
                    choiceSurface(keepFirst === first),
                  )}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5">
                    <input
                      type="radio"
                      name="survivor"
                      className="sr-only"
                      checked={keepFirst === first}
                      onChange={() => setKeepFirst(first)}
                    />
                    <SelectDot on={keepFirst === first} />
                    {describe(option.name, option.phone)}
                  </label>
                  <CopyablePhoneNumber number={option.phone} iconOnly />
                </div>
              );
            })}
          </fieldset>

          {/* Said back in the direction people get backwards. */}
          <p className="text-[13px] text-muted-foreground">
            {t("contacts.mergeDirection", {
              folded: describe(folded.name, folded.phone),
              survivor: describe(survivor.name, survivor.phone),
            })}
          </p>

          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={merge.isPending}
            onClick={() => {
              setError(null);
              merge.mutate(
                { fromContactId: folded.id, intoContactId: survivor.id },
                {
                  onSuccess: (result) => {
                    onClose();
                    // #695: a merge removes a record from view, so it gets the
                    // undo toast (docs/UNDO-AUDIT.md). Undo is the unmerge of
                    // the record that was folded in; the threads stay where the
                    // merge put them, which the unmerge confirmation says.
                    undoableToast({
                      undoLabel: t("thread.undo"),
                      message: t(
                        result.opted_out
                          ? "contacts.mergedOptedOut"
                          : "contacts.merged",
                      ),
                      onUndo: () =>
                        unmerge.mutate(folded.id, {
                          onSuccess: () =>
                            toast.success(t("contacts.mergedUndone")),
                          onError: (cause) =>
                            toast.error(
                              cause instanceof ApiError
                                ? cause.message
                                : t("contacts.unmergeFailed"),
                            ),
                        }),
                    });
                  },
                  onError: (cause) =>
                    setError(
                      cause instanceof ApiError
                        ? cause.message
                        : t("contacts.mergeFailed"),
                    ),
                },
              );
            }}
          >
            {merge.isPending ? t("contacts.merging") : t("contacts.merge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
