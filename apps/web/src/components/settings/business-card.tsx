"use client";

import { LOCALE_LABELS, LOCALES } from "@loonext/shared";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { TimezoneSelect } from "@/components/settings/timezone-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";

/** The longest name the API accepts. */
const COMPANY_NAME_MAX = 200;

/**
 * What the business is called, which clock it keeps, and the language its
 * automatic texts go out in. Only the name needs a save button, and it appears
 * once the name differs. *Applying: Relationship Strength.*
 */
export function BusinessCard({ company }: { company: CompanyView }) {
  const t = useT();
  return (
    <SettingsCard id="workspace-name" title={t("appShell.workspaceBusinessTitle")}>
      <div className="divide-y divide-border-subtle">
        <NameRow company={company} />
        <TimezoneRow company={company} />
        <LanguageRow company={company} />
      </div>
    </SettingsCard>
  );
}

function NameRow({ company }: { company: CompanyView }) {
  const t = useT();
  const update = useUpdateCompany();
  const [saved, setSaved] = useState(company.name);
  const [name, setName] = useState(company.name);
  if (saved !== company.name) {
    setSaved(company.name);
    setName(company.name);
  }
  const trimmed = name.trim();

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (trimmed === "") return;
    update.mutate(
      { name: trimmed },
      {
        onSuccess: () => toast.success(t("appShell.workspaceNameSaved")),
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.workspaceNameSaveFailed"),
          ),
      },
    );
  }

  return (
    <SettingRow htmlFor="company-name" label={t("appShell.workspaceNameTitle")}>
      <form className="flex gap-2" onSubmit={save}>
        <Input
          id="company-name"
          className="sm:max-w-80"
          value={name}
          maxLength={COMPANY_NAME_MAX}
          autoComplete="organization"
          onChange={(event) => setName(event.target.value)}
        />
        {trimmed !== company.name && (
          <Button type="submit" disabled={trimmed === "" || update.isPending}>
            {update.isPending ? t("common.saving") : t("common.save")}
          </Button>
        )}
      </form>
    </SettingRow>
  );
}

function TimezoneRow({ company }: { company: CompanyView }) {
  const t = useT();
  const update = useUpdateCompany();
  const zone = (update.isPending ? update.variables.timezone : null) ?? company.timezone;
  const time = new Intl.DateTimeFormat(t.locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  }).format(new Date());

  function save(timezone: string) {
    update.mutate(
      { timezone },
      {
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.workspaceTimezoneSaveFailed"),
          ),
      },
    );
  }

  return (
    <SettingRow
      id="time-zone"
      htmlFor="company-timezone"
      label={t("appShell.workspaceTimezoneTitle")}
      hint={t("appShell.workspaceTimezoneDescription", { time })}
    >
      <TimezoneSelect
        id="company-timezone"
        value={zone}
        onChange={save}
        disabled={update.isPending}
      />
    </SettingRow>
  );
}

function LanguageRow({ company }: { company: CompanyView }) {
  const t = useT();
  const update = useUpdateCompany();
  const locale = (update.isPending ? update.variables.locale : null) ?? company.locale;

  function save(next: CompanyView["locale"]) {
    if (next === locale) return;
    update.mutate(
      { locale: next },
      {
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError
              ? cause.message
              : t("settings.languageSaveFailed"),
          ),
      },
    );
  }

  return (
    <SettingRow
      id="language"
      label={t("settings.languageTitle")}
      hint={t("settings.languageDescription")}
    >
      <SegmentedControl
        ariaLabel={t("settings.languageTitle")}
        className="w-fit"
        value={locale}
        onChange={save}
        options={LOCALES.map((option) => ({
          value: option,
          label: LOCALE_LABELS[option],
        }))}
      />
    </SettingRow>
  );
}
