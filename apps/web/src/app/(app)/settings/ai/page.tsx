"use client";

import { LouSettings } from "@/components/settings/lou-settings";
import { SettingsPage } from "@/components/settings/section";
import { useT } from "@/i18n/provider";

export default function LouSettingsPage() {
  const t = useT();
  return (
    <SettingsPage title={t("shell.navLou")} description={t("shell.louDescription")}>
      <LouSettings />
    </SettingsPage>
  );
}
