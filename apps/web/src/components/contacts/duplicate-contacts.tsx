"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ChoiceCards } from "@/components/ui/choice-cards";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useContacts, useDuplicateContacts, useMergeContacts, useUnmergeContact } from "@/lib/api/contacts";
import type { DuplicatePair } from "@/lib/api/contacts";
import { flattenPages } from "@/lib/api/pagination";
import { formatPhone } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #246: two contacts that look like one person, as one row above the list. It
 * finds the reader, because nobody looks for duplicates they don't know about.
 */
export function DuplicateContacts({ canMerge }: { canMerge: boolean }) {
  const t = useT();
  const duplicates = useDuplicateContacts();
  const [merging, setMerging] = useState<DuplicatePair | null>(null);
  const [showAll, setShowAll] = useState(false);

  const pairs = duplicates.data?.data ?? [];
  if (!canMerge || pairs.length === 0) return null;
  const more = pairs.length - 1;

  return (
    <>
      <div className="divide-y divide-border-subtle overflow-hidden rounded-lg border bg-card">
        {(showAll ? pairs : pairs.slice(0, 1)).map((pair) => (
          <ItemRow
            key={`${pair.contact_a}:${pair.contact_b}`}
            className="px-4"
            title={pairTitle(pair, t)}
            detail={t("contacts.twoNumbers", {
              first: formatPhone(pair.phone_a),
              second: formatPhone(pair.phone_b),
            })}
            onOpen={() => setMerging(pair)}
          />
        ))}
        {more > 0 && !showAll && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="flex min-h-11 w-full items-center gap-1 px-4 text-left text-sm text-muted-foreground transition-colors duration-150 ease-out hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {t("contacts.showMorePairs", { count: more })}
            <ChevronDown className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>

      <MergeDialog pair={merging} onClose={() => setMerging(null)} />
    </>
  );
}

function pairTitle(pair: DuplicatePair, t: Translate): string {
  const first = pair.name_a?.trim();
  const isShared = first && first.toLowerCase() === pair.name_b?.trim().toLowerCase();
  return isShared ? t("contacts.isHereTwice", { name: first }) : t("contacts.twoLookLikeOne");
}

/** One of the two to choose: its name, its number and when they last wrote or called. */
function useChoice(id: string, name: string | null, phone: string) {
  const t = useT();
  // The pair doesn't say when, and the list does.
  const { data } = useContacts(phone.replace(/^\+1/, ""));
  const contact = flattenPages(data).find((row) => row.id === id);
  let active = "\u00A0"; // Holds the line while it loads.
  if (contact?.last_activity_at) {
    active = t("contacts.lastActiveWhen", {
      when: formatTimestamp(contact.last_activity_at, { t }),
    });
  } else if (contact) {
    active = t("contacts.noTextingActivity");
  }
  const number = formatPhone(phone);
  const trimmed = name?.trim();
  return {
    value: id,
    label: trimmed || number,
    description: trimmed ? `${number}\n${active}` : active,
  };
}

/**
 * Asks which record stays. The other's messages, tasks and photos move to it, and
 * the undo brings the other record back.
 */
export function MergeDialog({
  pair,
  onClose,
}: {
  pair: DuplicatePair | null;
  onClose: () => void;
}) {
  // The key keeps a choice made for one pair from being the choice for the next.
  return (
    pair && <OpenMergeDialog key={pair.contact_a + pair.contact_b} pair={pair} onClose={onClose} />
  );
}

function OpenMergeDialog({ pair, onClose }: { pair: DuplicatePair; onClose: () => void }) {
  const t = useT();
  const first = useChoice(pair.contact_a, pair.name_a, pair.phone_a);
  const second = useChoice(pair.contact_b, pair.name_b, pair.phone_b);
  const merge = useMergeContacts();
  const unmerge = useUnmergeContact();
  const [keep, setKeep] = useState(pair.contact_a);
  const [error, setError] = useState<string | null>(null);

  const folded = keep === pair.contact_a ? pair.contact_b : pair.contact_a;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("contacts.mergeKeepWhich")}</DialogTitle>
          <DialogDescription>{t("contacts.mergeEverythingMoves")}</DialogDescription>
        </DialogHeader>

        <ChoiceCards
          ariaLabel={t("contacts.mergeKeepWhich")}
          value={keep}
          onChange={setKeep}
          options={[first, second]}
        />

        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={merge.isPending}
            onClick={() => {
              setError(null);
              merge.mutate(
                { fromContactId: folded, intoContactId: keep },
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
                        unmerge.mutate(folded, {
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
