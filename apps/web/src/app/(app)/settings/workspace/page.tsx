"use client";

import { capabilitiesOf } from "@loonext/shared";

import { BusinessCard } from "@/components/settings/business-card";
import { BusinessIdentityCard } from "@/components/settings/business-identity-card";
import { CloseWorkspaceCard } from "@/components/settings/close-workspace-card";
import { ContactFieldsCard } from "@/components/settings/contact-fields-card";
import { ExportDataCard } from "@/components/settings/export-data-card";
import { NewCustomerCard } from "@/components/settings/new-customer-card";
import { SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { companyAllows } from "@/lib/api/company-actions";
import { useRegistration } from "@/lib/api/registration";
import { useActiveCompany } from "@/lib/company/provider";

function WorkspaceSkeleton() {
  const t = useT();
  return (
    <div className="space-y-6" aria-label={t("appShell.workspaceLoading")}>
      <Skeleton className="h-80 w-full rounded-lg" />
      <Skeleton className="h-52 w-full rounded-lg" />
      <Skeleton className="h-32 w-full rounded-lg" />
    </div>
  );
}

export default function WorkspaceSettingsPage() {
  const t = useT();
  const company = useCompany();
  const registration = useRegistration();
  const { role } = useActiveCompany();
  const brand = registration.data?.brand;

  // #595: the same capability the export route asks for.
  const canExport = role ? capabilitiesOf(role).includes("contacts.bulk") : false;
  const canClose =
    role === "owner" && company.data !== undefined && companyAllows(company.data, "close");

  return (
    <SettingsPage title={t("appShell.workspaceTitle")}>
      {company.isPending || registration.isPending ? (
        <WorkspaceSkeleton />
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          <BusinessCard company={company.data} />
          <NewCustomerCard company={company.data} />
          <ContactFieldsCard />
          {(canExport || canClose || brand) && (
            <section className="divide-y divide-border-subtle rounded-lg border bg-card px-5 sm:px-6">
              {brand && <BusinessIdentityCard country={company.data.country} brand={brand} />}
              {/* #227: above closing, because a copy is wanted before the end. */}
              {canExport && <ExportDataCard />}
              {canClose && <CloseWorkspaceCard company={company.data} />}
            </section>
          )}
        </div>
      ))}
    </SettingsPage>
  );
}
