"use client";

import Link from "next/link";

import { SettingsCard } from "@/components/settings/section";
import { useT } from "@/i18n/provider";
import type { CompanyView, RegistrationRow } from "@/lib/api/types";

function field(data: RegistrationRow["data"], key: string): string {
  const value = data?.[key];
  return typeof value === "string" ? value : "";
}

/** What carriers have on file, once there is something on file. */
export function BusinessIdentityCard({
  country,
  brand,
}: {
  country: CompanyView["country"];
  brand: RegistrationRow;
}) {
  const t = useT();
  const { data } = brand;
  const legalName = brand.sole_proprietor
    ? `${field(data, "firstName")} ${field(data, "lastName")}`.trim()
    : field(data, "companyName");
  const address = ["street", "city", "state", "postalCode"]
    .map((key) => field(data, key))
    .filter(Boolean)
    .join(", ");
  const rows = [
    [t("appShell.workspaceLegalName"), legalName],
    [
      country === "US"
        ? t("appShell.workspaceIdEin")
        : t("appShell.workspaceIdBusinessNumber"),
      brand.sole_proprietor ? "" : field(data, "ein"),
    ],
    [t("appShell.workspaceAddress"), address],
    [t("appShell.workspaceWebsite"), field(data, "website")],
    [t("appShell.workspaceContact"), field(data, "email")],
  ].filter(([, value]) => value !== "");
  if (rows.length === 0) return null;

  return (
    <SettingsCard id="business-identification"
      title={t("appShell.workspaceIdentityTitle")}
      description={t("appShell.workspaceIdentityDescription")}
    >
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <Link
        href="/settings/numbers"
        className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        {t("appShell.workspaceManageRegistration")}
      </Link>
    </SettingsCard>
  );
}
