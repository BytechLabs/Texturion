"use client";

import {
  awayEmergencyNotice,
  copyForContact,
  effectiveEmergencyKeywords,
  emergencyKeywordError,
} from "@loonext/shared";
import { X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchRow } from "@/components/settings/company-switch-row";
import { EmergencyNotice } from "@/components/settings/emergency-notice";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";

const WORDS_CAP = 10;

/**
 * Everything about an emergency in one place: whether a word alerts the whole
 * crew, which words, and what goes back to the customer (#414, #460, #553).
 * *Applying: Relationship Strength.*
 */
export function EmergencyCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const copy = copyForContact(null, company.locale);

  return (
    <SettingsCard id="emergency-words" title={t("settings.emergencyTitle")}>
      <CompanySwitchRow
        settingKey="emergency_keyword_enabled"
        saved={company.emergency_keyword_enabled}
        onByDefault
        canEdit={canEdit}
        label={t("settings.emergencyAlertLabel")}
        hint={t("settings.emergencyAlertHelp")}
      >
        {(alerting) =>
          alerting ? (
            <>
              <EmergencyWords company={company} canEdit={canEdit} />
              <div className="border-t border-border-subtle pt-5">
                <CompanySwitchRow
                  settingKey="emergency_reply_enabled"
                  saved={company.emergency_reply_enabled}
                  onByDefault
                  canEdit={canEdit}
                  label={t("settings.emergencyReplySwitch")}
                  hint={t("settings.emergencyReplySwitchHelp")}
                >
                  {(replying) =>
                    replying && (
                      <AutoMessageForm
                        settingKey="emergency_message"
                        label={t("settings.emergencyMessageLabel")}
                        // Nobody can remove this line, so say so before a customer does.
                        hint={t("settings.emergencySafetyNote", {
                          line: copy.emergencySafetyLine,
                        })}
                        saved={company.emergency_message}
                        defaultText={copy.emergencyAck}
                        canEdit={canEdit}
                        saveLabel={t("settings.emergencySave")}
                        savedNotice={t("settings.emergencySaved")}
                      />
                    )
                  }
                </CompanySwitchRow>
              </div>
            </>
          ) : (
            company.away_enabled && (
              <EmergencyNotice
                notice={awayEmergencyNotice({
                  say: t,
                  emergencyEnabled: false,
                  awayMessage: company.away_message ?? copy.awayReply,
                  keywords: effectiveEmergencyKeywords(company.emergency_effective_keywords),
                })}
              />
            )
          )
        }
      </CompanySwitchRow>
    </SettingsCard>
  );
}

/** The words that count. Adding or removing one saves it. */
function EmergencyWords({ company, canEdit }: { company: CompanyView; canEdit: boolean }) {
  const t = useT();
  const update = useUpdateCompany();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // An API older than #460 sends no list; the shared rule reads that as the product's.
  const words =
    (update.isPending ? update.variables.emergency_keywords : null) ??
    effectiveEmergencyKeywords(company.emergency_effective_keywords);

  function save(next: string[]) {
    setError(null);
    update.mutate(
      { emergency_keywords: next },
      {
        onError: (cause) =>
          toast.error(cause instanceof ApiError ? cause.message : t("settings.saveFailed")),
      },
    );
  }

  function add() {
    const word = draft.trim().toUpperCase();
    const problem = emergencyKeywordError(word, t);
    if (problem) setError(problem);
    else if (words.includes(word)) setError(t("settings.emergencyWordDuplicate", { word }));
    else if (words.length >= WORDS_CAP) setError(t("settings.emergencyWordLimit"));
    else {
      save([...words, word]);
      setDraft("");
    }
  }

  function remove(word: string) {
    if (words.length === 1) setError(t("settings.emergencyWordLastOne"));
    else save(words.filter((other) => other !== word));
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("settings.emergencyWordsLabel")}</p>
      <div className="flex flex-wrap gap-2">
        {words.map((word) => (
          <span
            key={word}
            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm"
          >
            {word}
            {canEdit && (
              <button
                type="button"
                onClick={() => remove(word)}
                disabled={update.isPending}
                aria-label={t("settings.emergencyWordRemoveAria", { word })}
                className="inline-grid size-11 place-items-center rounded-md text-muted-foreground hover:text-foreground md:size-4"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </span>
        ))}
      </div>
      {canEdit && (
        <div className="flex gap-2 pt-1">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") add();
            }}
            maxLength={15}
            placeholder={t("settings.emergencyWordAddAria")}
            aria-label={t("settings.emergencyWordAddAria")}
            className="max-w-56"
          />
          <Button
            type="button"
            variant="outline"
            onClick={add}
            disabled={draft.trim() === "" || update.isPending}
          >
            {t("settings.addAction")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
