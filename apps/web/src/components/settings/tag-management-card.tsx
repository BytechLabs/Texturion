"use client";

import { useState } from "react";

import { ItemRow } from "@/components/ui/item-row";
import { SimpleSelect } from "@/components/ui/simple-select";
import { SettingsCard } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useMergeTags, useTagUsage, useUpdateTag } from '@/lib/api/tags';
import type { TagUsage } from '@/lib/api/tags';
import { Input } from "@/components/ui/input";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #298 — the tag list, with how much each one is actually used, and a way to
 * fold the duplicates together.
 *
 * # Why usage is the headline and not the names
 *
 * "Cleanup is impossible without being able to see the problem." A list of
 * forty tag names tells an admin nothing — every one of them looked reasonable
 * to whoever made it. A list ordered by USE makes both problems visible at
 * once: the near-duplicates sit next to each other with wildly different
 * counts, and the dead ones are all at the bottom with zero.
 *
 * *Applying: Meaningful Highlights & Context — the count IS the insight here,
 * so it is the thing the eye lands on. Zen of Clarity — one plain row per tag,
 * and what can be done with it opens when the row is pressed.*
 *
 * # Ethical Friction, and why merge earns it
 *
 * A merge rewrites how a workspace's history is categorised, and unlike a
 * rename it cannot be undone by typing the old name back. The dialog names the
 * direction in plain words and says what will happen to the threads, because
 * "merge A into B" is exactly the phrasing people get backwards.
 */
export function TagManagementCard({ canManage }: { canManage: boolean }) {
  const t = useT();
  const usage = useTagUsage();
  const [editing, setEditing] = useState<TagUsage | null>(null);
  const [merging, setMerging] = useState<TagUsage | null>(null);

  if (usage.isPending) {
    return <Skeleton className="h-40 w-full rounded-lg" />;
  }
  const rows = usage.data?.data ?? [];
  if (rows.length === 0) return null;

  return (
    <>
      <SettingsCard id="tags"
        title={t("settingsMore.tagsTitle")}
        description={t("settingsMore.tagsDescription")}
      >
        <div className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <ItemRow
              key={row.tag_id}
              title={row.name}
              detail={<TagDetail row={row} />}
              onOpen={canManage ? () => setEditing(row) : undefined}
            />
          ))}
          {canManage && <TagLockRow />}
        </div>
      </SettingsCard>

      <TagDialog
        tag={editing}
        canMerge={rows.length > 1}
        onClose={() => setEditing(null)}
        onMerge={() => {
          setEditing(null);
          setMerging(editing);
        }}
      />

      <MergeDialog
        from={merging}
        others={rows.filter((r) => r.tag_id !== merging?.tag_id)}
        onClose={() => setMerging(null)}
      />
    </>
  );
}

/** How much a tag is used, and what it means when somebody has said. */
function TagDetail({ row }: { row: TagUsage }) {
  const t = useT();
  return (
    <>
      <span className="block tabular-nums">
        {row.uses === 0
          ? t("settingsMore.tagNeverUsed")
          : (row.uses === 1
            ? t("settingsMore.tagUsesOne", { count: row.uses })
            : t("settingsMore.tagUsesMany", { count: row.uses }))}
        {/* Last used, beside the count: a tag with forty uses and nothing
            since March is a category the crew has stopped believing in, and
            the count alone cannot say that. */}
        {row.last_used !== null &&
          t("settingsMore.tagLastUsed", {
            when: formatTimestamp(row.last_used, { style: "long", t }),
          })}
      </span>
      {row.description && <span className="block">{row.description}</span>}
    </>
  );
}

/** What can be done with one tag: say what it means, or fold it into another. */
function TagDialog({
  tag,
  canMerge,
  onClose,
  onMerge,
}: {
  tag: TagUsage | null;
  canMerge: boolean;
  onClose: () => void;
  onMerge: () => void;
}) {
  const t = useT();
  const update = useUpdateTag();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastTag, setLastTag] = useState<TagUsage | null>(null);

  if (tag !== lastTag) {
    setLastTag(tag);
    setDraft(tag?.description ?? "");
    setError(null);
  }

  function save() {
    if (!tag) return;
    setError(null);
    update.mutate(
      { tagId: tag.tag_id, patch: { description: draft.trim() || null } },
      {
        onSuccess: onClose,
        onError: (cause) =>
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("settingsMore.saveThatFailed"),
          ),
      },
    );
  }

  return (
    <Dialog open={tag !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{tag?.name}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="tag-description">{t("settingsMore.tagDescriptionLabel")}</Label>
            <Input
              id="tag-description"
              value={draft}
              maxLength={200}
              onChange={(event) => setDraft(event.target.value)}
            />
            {error !== null && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            {canMerge && (
              <Button type="button" variant="outline" className="sm:mr-auto" onClick={onMerge}>
                {t("settingsMore.tagMerge")}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MergeDialog({
  from,
  others,
  onClose,
}: {
  from: TagUsage | null;
  others: TagUsage[];
  onClose: () => void;
}) {
  const t = useT();
  const merge = useMergeTags();
  const [into, setInto] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);

  if (from !== null && from.tag_id !== lastId) {
    setLastId(from.tag_id);
    setInto("");
    setError(null);
  }

  const target = others.find((o) => o.tag_id === into) ?? null;

  return (
    <Dialog open={from !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("settingsMore.tagMergeTitle", { name: from?.name ?? "" })}
          </DialogTitle>
          <DialogDescription>
            {t("settingsMore.tagMergeBody", { name: from?.name ?? "" })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <SimpleSelect
            value={into}
            onValueChange={setInto}
            placeholder={t("settingsMore.tagMergeKeepWhich")}
            options={others.map((tag) => ({ value: tag.tag_id, label: tag.name }))}
          />
          {target && from && (
            // Said back in the direction people get backwards. "Merge A into B"
            // is ambiguous to almost everybody; a sentence naming what survives
            // is not.
            <p className="text-[13px] text-muted-foreground">
              {from.uses === 1
                ? t("settingsMore.tagMergeOutcomeOne", {
                    count: from.uses,
                    into: target.name,
                    name: from.name,
                  })
                : t("settingsMore.tagMergeOutcomeMany", {
                    count: from.uses,
                    into: target.name,
                    name: from.name,
                  })}
            </p>
          )}
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={into === "" || merge.isPending}
            onClick={() => {
              if (!from) return;
              setError(null);
              merge
                .mutateAsync({ fromTagId: from.tag_id, intoTagId: into })
                .then(onClose)
                .catch((error_: unknown) => {
                  setError(
                    error_ instanceof ApiError
                      ? error_.message
                      : t("settingsMore.tagMergeFailed"),
                  );
                });
            }}
          >
            {merge.isPending
              ? t("settingsMore.tagMerging")
              : t("settingsMore.tagMerge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * #298 acceptance 4 — restricting who may INVENT a tag. Off by default.
 *
 * # Why this exists at all, given the issue argues against taxonomies
 *
 * #298's own devil's advocate: "the temptation is to impose a taxonomy. That
 * is the wrong move for this market — a plumber's categories are not an HVAC
 * company's, and a locked-down tag list would be ignored in favour of the
 * notes field." That argument is against US imposing one. A crew that has
 * BUILT a vocabulary and wants it held still is the opposite case, and this is
 * the only thing here they cannot do without us.
 *
 * # It restricts creation, never attachment
 *
 * A tech who cannot categorise a thread does not categorise it in the notes
 * instead — they leave it uncategorised, and the workspace loses the data it
 * turned this on to protect. So every existing tag stays one tap away for
 * everybody, and the switch says so.
 */
function TagLockRow() {
  const t = useT();
  const company = useCompany();
  const update = useUpdateCompany();
  const [error, setError] = useState<string | null>(null);

  if (company.data === undefined) return null;

  return (
    <SettingRow
      id="tag-lock"
      htmlFor="tags-locked"
      label={t("settingsMore.tagLockLabel")}
      hint={t("settingsMore.tagLockHint")}
      control={
        <Switch
          id="tags-locked"
          checked={company.data.tags_locked}
          disabled={update.isPending}
          onCheckedChange={(next) => {
            setError(null);
            update.mutate(
              { tags_locked: next },
              {
                onError: (cause) => {
                  setError(
                    cause instanceof ApiError
                      ? cause.message
                      : t("settingsMore.saveFailed"),
                  );
                },
              },
            );
          }}
        />
      }
    >
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </SettingRow>
  );
}
