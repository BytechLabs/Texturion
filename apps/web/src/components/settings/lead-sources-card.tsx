"use client";

import { Archive, ChevronDown, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { LeadSourceNameForm } from "@/components/settings/lead-source-name-form";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  activeSources,
  useCreateLeadSource,
  useLeadSources,
  useSetNumberLeadSource,
  useUpdateLeadSource,
} from "@/lib/api/lead-sources";
import type { LeadSource } from "@/lib/api/lead-sources";
import type { PhoneNumberSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const NOT_TRACKED = "none";

const SUGGESTIONS: MessageKey[] = [
  "settings.leadSourceTruck",
  "settings.leadSourceYardSign",
  "settings.leadSourceGoogle",
  "settings.leadSourceFacebook",
  "settings.leadSourceWordOfMouth",
];

/**
 * #301: where customers come from. A source on a number counts every call and text to it,
 * so the numbers come first; the list itself is only named and tidied.
 *
 * Sources are archived, never deleted: a report about last quarter still has to name them.
 */
export function LeadSourcesCard({
  numbers,
  canEdit,
}: {
  numbers: PhoneNumberSummary[];
  canEdit: boolean;
}) {
  const t = useT();
  const sources = useLeadSources();
  const update = useUpdateLeadSource();
  const [showsArchived, setShowsArchived] = useState(false);

  const rows = sources.data?.data ?? [];
  const active = activeSources(rows);
  const archived = rows.filter((row) => row.archived_at !== null);
  // One number carries every customer, so a source on it says nothing about any of them.
  const isTracking = rows.some((row) => row.number_ids.length > 0);
  const showsNumbers = canEdit && active.length > 0 && (numbers.length > 1 || isTracking);

  function setArchived(id: string, isArchived: boolean) {
    update.mutate(
      { id, archived: isArchived },
      { onError: (error) => toast.error(saveError(error, t("settings.leadSourceSaveFailed"))) },
    );
  }

  if (!sources.data || (rows.length === 0 && !canEdit)) return null;

  return (
    <SettingsCard
      id="lead-sources"
      title={t("settings.leadSourcesTitle")}
      description={
        rows.length === 0
          ? t("settings.leadSourcesEmpty")
          : (showsNumbers ? t("settings.leadSourcesDescription") : undefined)
      }
    >
      <div className="space-y-5">
        {showsNumbers && (
          <ul className="space-y-3">
            {numbers.map((number) => (
              <NumberSource key={number.id} number={number} sources={active} />
            ))}
          </ul>
        )}

        {active.length > 0 && (
          <ul>
            {active.map((source) => (
              <SourceRow
                key={source.id}
                source={source}
                canEdit={canEdit}
                onArchive={() => setArchived(source.id, true)}
              />
            ))}
          </ul>
        )}

        {canEdit && <AddSource taken={rows} />}

        {canEdit && archived.length > 0 && (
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
            {showsArchived && (
              <ul>
                {archived.map((source) => (
                  <li key={source.id} className="flex min-h-10 items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate text-muted-foreground">{source.name}</span>
                    <Button variant="outline" size="sm" onClick={() => setArchived(source.id, false)}>
                      {t("settings.leadSourceRestoreAction")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

function NumberSource({ number, sources }: { number: PhoneNumberSummary; sources: LeadSource[] }) {
  const t = useT();
  const setSource = useSetNumberLeadSource();
  const current = sources.find((source) => source.number_ids.includes(number.id));
  const fieldId = `lead-source-${number.id}`;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <label htmlFor={fieldId} className="min-w-0 text-sm">
        {number.label ? <span className="mr-2">{number.label}</span> : null}
        {number.number_e164 && (
          <CopyablePhoneNumber
            number={number.number_e164}
            className={number.label ? "text-muted-foreground" : undefined}
          />
        )}
      </label>
      <SimpleSelect
        id={fieldId}
        className="w-full sm:w-52"
        value={current?.id ?? NOT_TRACKED}
        options={[
          { value: NOT_TRACKED, label: t("settings.leadSourceNotTracked") },
          ...sources.map((source) => ({ value: source.id, label: source.name })),
        ]}
        onValueChange={(next) =>
          setSource.mutate(
            { numberId: number.id, sourceId: next === NOT_TRACKED ? null : next },
            { onError: (error) => toast.error(saveError(error, t("settings.leadSourceSaveFailed"))) },
          )
        }
      />
    </li>
  );
}

function SourceRow({
  source,
  canEdit,
  onArchive,
}: {
  source: LeadSource;
  canEdit: boolean;
  onArchive: () => void;
}) {
  const t = useT();
  const update = useUpdateLeadSource();
  const [isRenaming, setIsRenaming] = useState(false);

  if (isRenaming) {
    return (
      <li className="py-1">
        <LeadSourceNameForm
          initialName={source.name}
          submitLabel={t("common.save")}
          onClose={() => setIsRenaming(false)}
          onSubmit={async (name) => {
            await update.mutateAsync({ id: source.id, name });
          }}
        />
      </li>
    );
  }
  return (
    <li className="flex min-h-10 items-center justify-between gap-3 text-sm">
      <span className="min-w-0 truncate">{source.name}</span>
      <RecordOverflowMenu
        label={t("recordMenu.moreActionsFor", { name: source.name })}
        actions={[
          {
            id: "rename",
            label: t("settings.leadSourceRenameAction"),
            icon: Pencil,
            group: "primary",
            allowed: canEdit,
            onSelect: () => setIsRenaming(true),
          },
          {
            id: "archive",
            label: t("settings.leadSourceArchiveAction"),
            icon: Archive,
            group: "primary",
            allowed: canEdit,
            onSelect: onArchive,
          },
        ]}
      />
    </li>
  );
}

/** The usual places are one press each; anything else is typed. */
function AddSource({ taken }: { taken: LeadSource[] }) {
  const t = useT();
  const create = useCreateLeadSource();
  const [isTyping, setIsTyping] = useState(false);

  const names = new Set(taken.map((source) => source.name.toLowerCase()));
  const suggestions = SUGGESTIONS.map((key) => t(key)).filter((name) => !names.has(name.toLowerCase()));

  if (isTyping) {
    return (
      <LeadSourceNameForm
        submitLabel={t("settings.addAction")}
        onClose={() => setIsTyping(false)}
        onSubmit={async (name) => {
          await create.mutateAsync(name);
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
        {t("settings.leadSourceOther")}
      </ChoiceChip>
    </div>
  );
}

function saveError(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
