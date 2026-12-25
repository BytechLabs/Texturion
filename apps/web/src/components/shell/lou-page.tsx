"use client";

import { LouSettings } from "@/components/settings/lou-settings";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";

export function LouPage() {
  const t = useT();
  return (
    <PageFrame className="space-y-6">
      <PageHeader title={t("shell.navLou")} description={t("shell.louDescription")} />
      <LouSettings />
    </PageFrame>
  );
}
