"use client";

import { toast } from "sonner";

import { AddSource, saveError } from "@/components/settings/lead-sources-card";
import { ChoiceCards } from "@/components/ui/choice-cards";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import { activeSources, useLeadSources, useSetNumberLeadSource } from "@/lib/api/lead-sources";
import type { LeadSource } from "@/lib/api/lead-sources";

const NOT_TRACKED = "none";

function sourceOf(numberId: string, sources: LeadSource[]): LeadSource | undefined {
  return activeSources(sources).find((source) => source.number_ids.includes(numberId));
}

/**
 * #301: where one number's customers come from, as a row of what the number opens. The
 * only number carries every customer, so a source on it says nothing about any of them.
 */
export function NumberSourceRow({
  numberId,
  isOnlyNumber,
  onOpen,
}: {
  numberId: string;
  isOnlyNumber: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const rows = useLeadSources().data?.data;
  if (!rows || (isOnlyNumber && !rows.some((row) => row.number_ids.length > 0))) return null;
  return (
    <ItemRow
      title={t("settings.numberSourceTitle")}
      value={sourceOf(numberId, rows)?.name ?? t("settings.leadSourceNotTracked")}
      onOpen={onOpen}
    />
  );
}

/** The sources to choose from. A choice is saved as it is made. */
export function NumberSourceDialog({
  numberId,
  open,
  onOpenChange,
}: {
  numberId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <SourceChoice numberId={numberId} />
      </DialogContent>
    </Dialog>
  );
}

function SourceChoice({ numberId }: { numberId: string }) {
  const t = useT();
  const setSource = useSetNumberLeadSource();
  const rows = useLeadSources().data?.data ?? [];
  const active = activeSources(rows);

  function choose(sourceId: string | null) {
    setSource.mutate(
      { numberId, sourceId },
      { onError: (error) => toast.error(saveError(error, t("settings.leadSourceSaveFailed"))) },
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("settings.numberSourceTitle")}</DialogTitle>
        <DialogDescription>{t("settings.numberSourceNote")}</DialogDescription>
      </DialogHeader>
      {active.length > 0 && (
        <ChoiceCards
          ariaLabel={t("settings.numberSourceTitle")}
          value={sourceOf(numberId, rows)?.id ?? NOT_TRACKED}
          options={[
            ...active.map((source) => ({ value: source.id, label: source.name })),
            { value: NOT_TRACKED, label: t("settings.leadSourceNotTracked") },
          ]}
          onChange={(value) => choose(value === NOT_TRACKED ? null : value)}
        />
      )}
      <AddSource taken={rows} suggests={active.length === 0} onAdded={(source) => choose(source.id)} />
    </>
  );
}
