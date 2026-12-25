"use client";

import { AddNumberCard } from "@/components/settings/add-number-card";
import { LeadSourcesCard } from "@/components/settings/lead-sources-card";
import { MyAccessCard } from "@/components/settings/my-access-card";
import { NumberCard } from "@/components/settings/number-card";
import { numberHoldState } from "@/components/settings/number-hold";
import { numbersWithCard } from "@/components/settings/number-list";
import { PortSection } from "@/components/settings/port-section";
import {
  isRegistrationUnfinished,
  RegistrationSection,
} from "@/components/settings/registration-section";
import { SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { TextEnableSection } from "@/components/settings/text-enable-section";
import { WebsiteWidgetCard } from "@/components/settings/website-widget-card";
import { Skeleton } from "@/components/ui/skeleton";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";
import { useHeldNumbers } from "@/lib/api/billing";
import { useCompany } from "@/lib/api/companies";
import { useNumbers } from "@/lib/api/numbers";
import { usePortRequests } from "@/lib/api/porting";
import { useRegistration } from "@/lib/api/registration";
import { useTextEnablements } from "@/lib/api/text-enablement";
import type { CompanyView, PhoneNumberSummary } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { roleHasCapability } from "@loonext/shared";

/**
 * #232: where the snippet points. The configured app origin when there is one,
 * and otherwise wherever this page is being served from — so a snippet copied
 * out of a preview or a local run resolves instead of pointing at production.
 */
function widgetOrigin(): string {
  if (publicEnv.NEXT_PUBLIC_APP_ORIGIN) return publicEnv.NEXT_PUBLIC_APP_ORIGIN;
  return typeof window === "undefined" ? "" : window.location.origin;
}

export default function NumbersSettingsPage() {
  const t = useT();
  const company = useCompany();
  const numbers = useNumbers();
  const isWaiting = [
    company,
    numbers,
    usePortRequests(),
    useTextEnablements(),
    useRegistration(),
  ].some((query) => query.isPending);

  let content;
  if (isWaiting) {
    content = (
      <div className="space-y-6" aria-label={t("appShell.numbersLoading")}>
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-56 w-full rounded-lg" />
      </div>
    );
  } else if (company.data && numbers.data) {
    content = <Numbers company={company.data} all={numbers.data.data} />;
  } else {
    content = (
      <LoadError
        onRetry={() => {
          void company.refetch();
          void numbers.refetch();
        }}
      />
    );
  }
  return (
    <SettingsPage title={t("appShell.numbersTitle")}>{content}</SettingsPage>
  );
}

function Numbers({
  company,
  all,
}: {
  company: CompanyView;
  /** Released ones too. */
  all: PhoneNumberSummary[];
}) {
  const t = useT();
  const { role } = useActiveCompany();
  const registration = useRegistration();
  const isActive = company.subscription_status === "active";
  const canAdd = isActive && roleHasCapability(role, "numbers.manage");
  const canEdit = roleHasCapability(role, "settings.manage");
  const inUse = all.filter((number) => number.status !== "released");
  const isUnfinished = isRegistrationUnfinished(company, registration.data);
  /**
   * #523: why any suspended number here is suspended.
   *
   * Asked ONLY when there is a suspended row to explain, and only by a reader
   * who can read the route at all (it is behind `billing.manage`, so a member
   * gets a 403). A healthy workspace — which is nearly all of them, nearly all
   * the time — never spends this request, the same discipline `useMissedWhileOff`
   * and `usePauseOffer` follow on the billing screen.
   */
  const hasSuspended = all.some((number) => number.status === "suspended");
  const held = useHeldNumbers(
    hasSuspended && roleHasCapability(role, "billing.manage") && isActive,
  );

  return (
    <div id="numbers-list" className="space-y-6">
      {inUse.length === 0 && !canAdd && (
        <p className="rounded-lg border bg-card px-5 py-5 text-sm text-muted-foreground sm:px-6">
          {t("appShell.numbersNoneYet")}
        </p>
      )}
      {numbersWithCard(inUse).map((number) => (
        <NumberCard
          key={number.id}
          number={number}
          hold={numberHoldState({
            status: number.status,
            numberId: number.id,
            subscriptionActive: isActive,
            held: held.data,
          })}
          // #523: half of the release rule (`mayReleaseNumber`): a held number
          // may be given up, but not while the problem is the payment rather
          // than the plan.
          subscriptionActive={isActive}
          offersOwnSettings={
            inUse.length > 1 || (number.has_own_settings ?? true)
          }
        />
      ))}
      <PortSection country={company.country} numbers={inUse} />
      <TextEnableSection />
      {/* Directly under the numbers while it is what stops them texting, and
          out of the way once it is done. */}
      {isUnfinished && <RegistrationSection company={company} />}
      {/* #286: what this member cannot reach, and why. Renders nothing for
          anyone who reaches everything. */}
      <MyAccessCard />
      {canAdd && (
        <AddNumberCard company={company} numbersInUse={inUse.length} />
      )}
      {/* #232: gated on the capability the API gates the key with. */}
      {canEdit && <WebsiteWidgetCard appOrigin={widgetOrigin()} />}
      <LeadSourcesCard
        numbers={inUse.filter((number) => number.status === "active")}
        canEdit={canEdit}
      />
      {!isUnfinished && <RegistrationSection company={company} />}
    </div>
  );
}
