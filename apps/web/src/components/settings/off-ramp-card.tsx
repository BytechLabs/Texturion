"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/settings/section";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";

/** Two segments. Long enough to say where you went and how to reach you. */
const MAX = 320;

/** The count shows once the end is in sight, not from the first character. */
const COUNT_FROM = 280;

/**
 * #481: the text a business that left sends back to customers, while we still hold the number.
 *
 * The words are theirs. The box starts empty with a pale example, never a draft to accept, and
 * nothing is sent until they write something. The notice at the top of the page has the date it
 * all stops, so it isn't said again here. No persuasion: this business is winding down.
 */
export function OffRampCard() {
  const t = useT();
  const company = useCompany();
  const update = useUpdateCompany();
  const saved = company.data?.offramp_message ?? null;
  const [draft, setDraft] = useState("");

  // Seeded once the company loads, and not on every render — a controlled box
  // that re-seeds would fight somebody mid-sentence.
  useEffect(() => {
    if (saved !== null) setDraft(saved);
  }, [saved]);

  // Only for a workspace that is actually leaving. There is nothing to
  // configure while you are still here, and offering it would read as us
  // expecting you to go.
  if (company.data?.subscription_status !== "canceled") return null;

  const trimmed = draft.trim();
  const dirty = trimmed !== (saved ?? "");

  return (
    <SettingsCard id="off-ramp" title={t("settingsMore.offRampTitle")}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{t("settingsMore.offRampLead")}</p>

        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, MAX))}
          rows={3}
          placeholder={t("settingsMore.offRampPlaceholder")}
          // A whole example message, so it has to look unwritten.
          className="placeholder:text-muted-foreground/80"
          aria-label={t("settingsMore.offRampAria")}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          {trimmed.length > COUNT_FROM && (
            <p className="text-xs text-muted-foreground">
              {t("settingsMore.offRampCharacterCount", { count: trimmed.length, max: MAX })}
            </p>
          )}
          <div className="flex gap-2">
            {saved !== null && (
              <Button
                variant="outline"
                disabled={update.isPending}
                onClick={() => {
                  setDraft("");
                  update.mutate({ offramp_message: null });
                }}
              >
                {t("settingsMore.offRampTurnOff")}
              </Button>
            )}
            {/* Outline: "Resubscribe" at the top is the page's filled button. */}
            <Button
              variant="outline"
              disabled={!dirty || trimmed.length === 0 || update.isPending}
              onClick={() => update.mutate({ offramp_message: trimmed })}
            >
              {update.isPending
                ? t("common.saving")
                : (saved === null
                  ? t("settingsMore.offRampStartSending")
                  : t("common.save"))}
            </Button>
          </div>
        </div>
      </div>
    </SettingsCard>
  );
}
