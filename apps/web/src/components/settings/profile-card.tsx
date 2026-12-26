"use client";

import { LOCALE_LABELS, LOCALES } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import type { SubmitEvent } from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useMe, useUpdateDisplayName, useUpdateLocale } from "@/lib/api/me";
import { useActiveCompany } from "@/lib/company/provider";
import { useSingleKeyShortcuts } from "@/lib/inbox/shortcut-preference";

/** The longest name the API accepts. */
const NAME_MAX = 80;

/** Stored as null: follow the browser instead of a chosen language. */
const FOLLOW_BROWSER = "browser";

/** What teammates see of you, and how the app looks to you. */
export function ProfileCard() {
  const t = useT();
  return (
    <SettingsCard id="display-name" title={t("account.profileTitle")}>
      <div className="divide-y divide-border-subtle">
        <NameRow />
        <LanguageRow />
        <ThemeRow />
        <ShortcutsRow />
      </div>
    </SettingsCard>
  );
}

function NameRow() {
  const t = useT();
  const { displayName } = useActiveCompany();
  const update = useUpdateDisplayName();
  const [saved, setSaved] = useState(displayName);
  const [name, setName] = useState(displayName);
  if (saved !== displayName) {
    setSaved(displayName);
    setName(displayName);
  }
  const trimmed = name.trim();

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (trimmed === "") return;
    update.mutate(trimmed, {
      onSuccess: () => toast.success(t("account.nameSaved")),
      onError: () => toast.error(t("account.nameFailed")),
    });
  }

  return (
    <SettingRow htmlFor="your-name" label={t("account.name")}>
      <form className="flex gap-2" onSubmit={save}>
        <Input
          id="your-name"
          className="sm:max-w-80"
          value={name}
          maxLength={NAME_MAX}
          autoComplete="name"
          onChange={(event) => setName(event.target.value)}
        />
        {trimmed !== displayName && (
          <Button type="submit" disabled={trimmed === "" || update.isPending}>
            {update.isPending ? t("common.saving") : t("common.save")}
          </Button>
        )}
      </form>
    </SettingRow>
  );
}

function LanguageRow() {
  const t = useT();
  const me = useMe();
  const update = useUpdateLocale();

  function save(value: string) {
    const locale = LOCALES.find((option) => option === value) ?? null;
    update.mutate(locale, { onError: () => toast.error(t("account.languageFailed")) });
  }

  return (
    <SettingRow
      id="your-language"
      htmlFor="your-language-select"
      label={t("account.language")}
      control={
        <SimpleSelect
          id="your-language-select"
          className="w-auto shrink-0"
          value={me.data?.locale ?? FOLLOW_BROWSER}
          onValueChange={save}
          disabled={!me.data || update.isPending}
          options={[
            { value: FOLLOW_BROWSER, label: t("account.languageSameAsBrowser") },
            ...LOCALES.map((locale: Locale) => ({ value: locale, label: LOCALE_LABELS[locale] })),
          ]}
        />
      }
    />
  );
}

type Theme = "system" | "light" | "dark";

function ThemeRow() {
  const t = useT();
  const { theme, setTheme } = useTheme();
  // The saved theme is only known in the browser, after the first render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <SettingRow id="theme" label={t("account.theme")}>
      {mounted ? (
        <SegmentedControl
          ariaLabel={t("account.theme")}
          className="w-fit"
          value={(theme ?? "system") as Theme}
          onChange={setTheme}
          options={[
            {
              value: "system",
              label: t("account.themeSystem"),
              icon: <Monitor className="size-4" strokeWidth={1.75} aria-hidden />,
            },
            {
              value: "light",
              label: t("account.themeLight"),
              icon: <Sun className="size-4" strokeWidth={1.75} aria-hidden />,
            },
            {
              value: "dark",
              label: t("account.themeDark"),
              icon: <Moon className="size-4" strokeWidth={1.75} aria-hidden />,
            },
          ]}
        />
      ) : (
        <Skeleton className="h-9 w-64 max-w-full" />
      )}
    </SettingRow>
  );
}

const WIDER_THAN_A_PHONE = "(min-width: 768px)";

function onWidthChange(notify: () => void) {
  const query = window.matchMedia(WIDER_THAN_A_PHONE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

/** #694: WCAG 2.1.4, single-key shortcuts can be turned off. A phone has no keys to press. */
function ShortcutsRow() {
  const t = useT();
  const [enabled, setEnabled] = useSingleKeyShortcuts();
  const isWide = useSyncExternalStore(
    onWidthChange,
    () => window.matchMedia(WIDER_THAN_A_PHONE).matches,
    () => false,
  );
  if (!isWide) return null;

  return (
    <SettingRow
      id="shortcuts"
      htmlFor="single-key-shortcuts"
      label={t("account.shortcuts")}
      hint={t("account.shortcutsHint")}
      control={
        <Switch id="single-key-shortcuts" checked={enabled} onCheckedChange={setEnabled} />
      }
    />
  );
}
