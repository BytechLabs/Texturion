"use client";

import { LouAsking } from "@/components/lou/lou-asking";
import { LouSettings } from "@/components/settings/lou-settings";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useMeCompany } from "@/lib/api/me-company";

/**
 * Lou's page. Where asking Lou is switched on for the workspace it is the
 * place to ask, and the settings are one press away. Everywhere else it is
 * the settings, as it has been.
 */
export function LouPage() {
  const t = useT();
  const me = useMeCompany();
  // Until it is known which of the two this is, only what both share: no page that turns into the other.
  if (me.isPending) {
    return (
      <PageFrame>
        <PageHeader title={t("shell.navLou")} />
      </PageFrame>
    );
  }
  if (me.data?.flags?.["rollout:lou"] === true) return <LouAsking canAct={me.data.flags["rollout:lou-acts"] === true} />;
  return (
    <PageFrame className="space-y-6">
      <PageHeader title={t("shell.navLou")} description={t("shell.louDescription")} />
      <LouSettings />
    </PageFrame>
  );
}
