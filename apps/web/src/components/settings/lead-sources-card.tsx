"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { LeadSourceNameForm } from "@/components/settings/lead-source-name-form";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  activeSources,
  useCreateLeadSource,
  useLeadSources,
  useUpdateLeadSource,
} from "@/lib/api/lead-sources";
import type { LeadSource } from "@/lib/api/lead-sources";
import { cn } from "@/lib/utils";

const SUGGESTIONS: MessageKey[] = [
  "settings.leadSourceTruck",
  "settings.leadSourceYardSign",
  "settings.leadSourceGoogle",
  "settings.leadSourceFacebook",
  "settings.leadSourceWordOfMouth",
];

/**
 * #301: the list of places customers come from, behind one row. Which number is on which
 * is chosen on the number itself (`number-source.tsx`).
 *
 * Sources are archived, never deleted: a report about last quarter still has to name them.
 */
export function LeadSourcesCard() {
  const t = useT();
  const sources = useLeadSources();
  /** What the row opened: the list, or one source from it. */
  const [opened, setOpened] = useState<LeadSource | "list" | null>(null);

  if (!sources.data) return null;
  const rows = sources.data.data;
  const names = activeSources(rows).map((source) => source.name);

  return (
    <section id="lead-sources" className="rounded-lg border bg-card px-5 sm:px-6">
      <ItemRow
        title={t("settings.leadSourcesTitle")}
        detail={names.length > 0 ? names.join(", ") : t("settings.leadSourcesEmpty")}
        onOpen={() => setOpened("list")}
      />
      <Dialog open={opened !== null} onOpenChange={() => setOpened(null)}>
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          {opened === "list" && <SourceList rows={rows} onOpen={setOpened} />}
          {opened !== null && opened !== "list" && (
            <SourceActions source={opened} onDone={() => setOpened("list")} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function SourceList({ rows, onOpen }: { rows: LeadSource[]; onOpen: (source: LeadSource) => void }) {
  const t = useT();
  const [showsArchived, setShowsArchived] = useState(false);
  const active = activeSources(rows);
  const archived = rows.filter((row) => row.archived_at !== null);
  const list = (sources: LeadSource[]) => (
    <ul className="divide-y divide-border-subtle">
      {sources.map((source) => (
        <li key={source.id}>
          <ItemRow title={source.name} onOpen={() => onOpen(source)} />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("settings.leadSourcesTitle")}</DialogTitle>
      </DialogHeader>
      {active.length > 0 && list(active)}
      <AddSource taken={rows} />
      {archived.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showsArchived}
            className="tap-target flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            onClick={() => setShowsArchived(!showsArchived)}
          >
            {t("settings.leadSourcesArchived", { count: archived.length })}
            <ChevronDown
              aria-hidden
              className={cn("size-4 transition-transform", showsArchived && "rotate-180")}
            />
          </button>
          {showsArchived && list(archived)}
        </div>
      )}
    </>
  );
}

/** What can be done with one source. The list comes back once it is. */
function SourceActions({ source, onDone }: { source: LeadSource; onDone: () => void }) {
  const t = useT();
  const update = useUpdateLeadSource();
  const [isRenaming, setIsRenaming] = useState(false);
  const isArchived = source.archived_at !== null;

  let actions = (
    <div className="divide-y divide-border-subtle">
      {!isArchived && (
        <ItemRow title={t("settings.leadSourceRenameAction")} onOpen={() => setIsRenaming(true)} />
      )}
      <ItemRow
        title={t(
          isArchived ? "settings.leadSourceRestoreAction" : "settings.leadSourceArchiveAction",
        )}
        onOpen={() => {
          update.mutate(
            { id: source.id, archived: !isArchived },
            { onError: (error) => toast.error(saveError(error, t("settings.leadSourceSaveFailed"))) },
          );
          onDone();
        }}
      />
    </div>
  );
  if (isRenaming) {
    actions = (
      <LeadSourceNameForm
        initialName={source.name}
        submitLabel={t("common.save")}
        onClose={onDone}
        onSubmit={async (name) => {
          await update.mutateAsync({ id: source.id, name });
        }}
      />
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{source.name}</DialogTitle>
      </DialogHeader>
      {actions}
    </>
  );
}

/** The usual places are one press each; anything else is typed. */
export function AddSource({
  taken,
  suggests = true,
  onAdded,
}: {
  /** Whose names aren't suggested again. */
  taken: LeadSource[];
  suggests?: boolean;
  onAdded?: (source: LeadSource) => void;
}) {
  const t = useT();
  const create = useCreateLeadSource();
  const [isTyping, setIsTyping] = useState(false);

  const names = new Set(taken.map((source) => source.name.toLowerCase()));
  const suggestions = (suggests ? SUGGESTIONS : []).map((key) => t(key)).filter((name) => !names.has(name.toLowerCase()));

  if (isTyping) {
    return (
      <LeadSourceNameForm
        submitLabel={t("settings.addAction")}
        onClose={() => setIsTyping(false)}
        onSubmit={async (name) => {
          const added = await create.mutateAsync(name);
          onAdded?.(added);
        }}
      />
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {suggestions.map((name) => (
        <ChoiceChip
          key={name}
          chosen={false}
          disabled={create.isPending}
          onClick={() =>
            create.mutate(name, {
              onSuccess: onAdded,
              onError: (error) => toast.error(saveError(error, t("settings.leadSourceAddFailed"))),
            })
          }
        >
          <Plus className="size-3.5" aria-hidden />
          {name}
        </ChoiceChip>
      ))}
      <ChoiceChip chosen={false} onClick={() => setIsTyping(true)}>
        <Plus className="size-3.5" aria-hidden />
        {t(suggestions.length > 0 ? "settings.leadSourceOther" : "contacts.addLeadSource")}
      </ChoiceChip>
    </div>
  );
}

export function saveError(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
