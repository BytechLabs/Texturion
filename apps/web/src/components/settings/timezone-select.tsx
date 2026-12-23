"use client";

import { useMemo } from "react";

import { SearchablePicker } from "@/components/ui/searchable-picker";
import { useT } from "@/i18n/provider";
import { timezoneOptions } from "@/lib/settings/timezone-options";

/** The one time zone picker: the workspace's, a number's and a contact's. */
export function TimezoneSelect({
  value,
  onChange,
  disabled,
  id,
}: {
  value: string;
  onChange: (zone: string) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useT();
  const options = useMemo(() => timezoneOptions(value, t.locale), [value, t.locale]);

  return (
    <SearchablePicker
      id={id}
      value={value}
      onValueChange={onChange}
      options={options}
      disabled={disabled}
      ariaLabel={t("settingsMore.timezoneLabel")}
      searchPlaceholder={t("settingsMore.timezoneSearchPlaceholder")}
      emptyLabel={t("settingsMore.timezoneNoMatch")}
      className="sm:w-80"
    />
  );
}
