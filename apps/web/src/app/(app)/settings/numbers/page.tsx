"use client";

import { isRegistrationNeed, NEEDS_YOU_ANCHOR } from "@/components/registration/needs-you";
import { AddNumberCard } from "@/components/settings/add-number-card";
import { LeadSourcesCard } from "@/components/settings/lead-sources-card";
import { KeptNumberRow } from "@/components/settings/kept-number-row";
import { LandlineRow } from "@/components/settings/landline-row";
import { MyAccessCard } from "@/components/settings/my-access-card";
import { needsNumberChoice, NumberRow } from "@/components/settings/number-row";
import { numberHoldState } from "@/components/settings/number-hold";
import {
  bannerNumberFirst,
  isLandlineOrderOpen,
  isTransferOpen,
  landlineNeedsSomebody,
  numbersWithCard,
  portNeedsSomebody,
} from "@/components/settings/number-list";
import { PortRow } from "@/components/settings/port-row";
import {
  ApprovedRegistrationRow,
  isRegistrationUnfinished,
  needsRegistration,
  RegistrationSection,
} from "@/components/settings/registration-section";
import { SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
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
  const kept = all.filter((number) => number.status === "released" && number.kept_until);
  const isUnfinished = isRegistrationUnfinished(company, registration.data);
  const isRegistered = needsRegistration(company) && !isUnfinished;
  const needs = company.needs_you;
  const isRegistrationStuck = isUnfinished && isRegistrationNeed(needs);
  // A number nobody has picked yet goes above the ones that work.
  const rows = numbersWithCard(inUse).toSorted(
    (a, b) => Number(needsNumberChoice(b)) - Number(needsNumberChoice(a)),
  );
  const ports = usePortRequests();
  const transfers = bannerNumberFirst(ports.data?.data ?? [], needs).filter((port) =>
    isTransferOpen(port, inUse),
  );
  const transferRows = (isStuck: boolean) =>
    transfers
      .filter((port) => portNeedsSomebody(port) === isStuck)
      .map((port) => {
        const isNamedByBanner = port.phone_e164 === needs?.number;
        return (
          <li key={port.id} id={isNamedByBanner ? NEEDS_YOU_ANCHOR : undefined}>
            <PortRow port={port} isNamedByBanner={isNamedByBanner} />
          </li>
        );
      });
  const orders = useTextEnablements();
  const landlines = bannerNumberFirst(orders.data?.data ?? [], needs).filter(isLandlineOrderOpen);
  const landlineRows = (isStuck: boolean) =>
    landlines
      .filter((order) => landlineNeedsSomebody(order) === isStuck)
      .map((order) => {
        const isNamedByBanner = order.phone_e164 === needs?.number;
        return (
          <li key={order.id} id={isNamedByBanner ? NEEDS_YOU_ANCHOR : undefined}>
            <LandlineRow order={order} isNamedByBanner={isNamedByBanner} />
          </li>
        );
      });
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
      {inUse.length + kept.length === 0 && !canAdd && (
        <p className="rounded-lg border bg-card px-5 py-5 text-sm text-muted-foreground sm:px-6">
          {t("appShell.numbersNoneYet")}
        </p>
      )}
      {isRegistrationStuck && <RegistrationSection company={company} />}
      {/* What waits for somebody comes before the numbers that work. */}
      {rows.length + transfers.length + landlines.length + kept.length > 0 && (
        <ul className="divide-y divide-border-subtle rounded-lg border bg-card px-5 sm:px-6">
          {landlineRows(true)}
          {transferRows(true)}
          {rows.map((number) => (
            <li key={number.id}>
              <NumberRow
                number={number}
                hold={numberHoldState({
                  status: number.status,
                  numberId: number.id,
                  subscriptionStatus: company.subscription_status,
                  held: held.data,
                })}
                // #523: half of the release rule (`mayReleaseNumber`): a held number
                // may be given up, but not while the problem is the payment rather
                // than the plan.
                subscriptionActive={isActive}
                offersOwnSettings={
                  inUse.length > 1 || (number.has_own_settings ?? true)
                }
                isOnlyNumber={inUse.filter(({ status }) => status === "active").length === 1}
              />
            </li>
          ))}
          {transferRows(false)}
          {landlineRows(false)}
          {kept.map((number) => (
            <li key={number.id}>
              <KeptNumberRow number={number} until={number.kept_until!} />
            </li>
          ))}
        </ul>
      )}
      {(ports.isError || orders.isError) && (
        <LoadError
          onRetry={() => {
            if (ports.isError) void ports.refetch();
            if (orders.isError) void orders.refetch();
          }}
        />
      )}
      {/* Directly under the numbers while it is what stops them texting, and
          out of the way once it is done. */}
      {isUnfinished && !isRegistrationStuck && <RegistrationSection company={company} />}
      {/* #286: what this member cannot reach, and why. Renders nothing for
          anyone who reaches everything. */}
      <MyAccessCard />
      {canAdd && (
        <AddNumberCard company={company} numbersInUse={inUse.length} />
      )}
      {/* #232: gated on the capability the API gates the key with. */}
      {(canEdit || isRegistered) && (
        <section className="divide-y divide-border-subtle rounded-lg border bg-card px-5 sm:px-6">
          {canEdit && <WebsiteWidgetCard appOrigin={widgetOrigin()} />}
          {canEdit && <LeadSourcesCard />}
          {isRegistered && <ApprovedRegistrationRow />}
        </section>
      )}
      {!needsRegistration(company) && <RegistrationSection company={company} />}
    </div>
  );
}
