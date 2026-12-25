"use client";

import {
  billingCurrencyOf,
  currencyForCountry,
  EXTRA_NUMBER_CURRENCY,
  EXTRA_NUMBER_MONTHLY_CENTS,
  extraNumberBlockedReason,
  formatMoney,
} from "@loonext/shared";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ProvisionNumberDialog } from "@/components/settings/provision-number-dialog";
import { SettingsCard } from "@/components/settings/section";
import { StartPortDialog } from "@/components/settings/start-port-dialog";
import { StartTextEnableDialog } from "@/components/settings/start-text-enable-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** SPEC §2: Pro includes 2 numbers, Starter 1. */
const PLAN_NUMBER_LIMIT = { starter: 1, pro: 2 } as const;

type Way = "new" | "transfer" | "landline";

/**
 * The three ways to get another number, in one place. A transfer and a landline
 * need a number the plan already includes, so they are offered only while one is
 * free: the server refuses them otherwise, and that came after a long form.
 */
export function AddNumberCard({
  company,
  numbersInUse,
}: {
  company: CompanyView;
  numbersInUse: number;
}) {
  const t = useT();
  const [open, setOpen] = useState<Way | null>(null);
  const { plan } = company;

  if (!plan) return null;

  const hasFreeNumber = numbersInUse < PLAN_NUMBER_LIMIT[plan];
  const blockedReason = hasFreeNumber
    ? null
    : extraNumberBlockedReason(
        {
          plan,
          currentCount: numbersInUse,
          country: company.country,
          usTextingEnabled: company.us_texting_enabled,
          billingCurrency: billingCurrencyOf(company.billing_currency),
        },
        t,
      );
  const price = hasFreeNumber
    ? null
    : formatMoney(
        EXTRA_NUMBER_MONTHLY_CENTS[plan],
        EXTRA_NUMBER_CURRENCY,
        currencyForCountry(company.country),
        t.locale,
      );
  const dialog = (way: Way) => ({
    open: open === way,
    onOpenChange: (next: boolean) => setOpen(next ? way : null),
  });

  return (
    <SettingsCard id="add-number" title={t("settingsMore.provisionAddNumber")}>
      {blockedReason === null && (
        <ul className="-mx-5 -mt-5 divide-y divide-border-subtle last:-mb-5 sm:-mx-6">
          <WayRow
            title={t("settingsMore.addNumberNew")}
            note={
              price === null
                ? t("settingsMore.addNumberNewIncluded")
                : t("settingsMore.addNumberNewPrice", { price })
            }
            onClick={() => setOpen("new")}
          />
          {hasFreeNumber && (
            <>
              <WayRow
                id="port-number"
                title={t("settingsMore.portBringNumberTitle")}
                note={t("settingsMore.addNumberBringNote")}
                onClick={() => setOpen("transfer")}
              />
              <WayRow
                id="text-enable"
                title={t("settingsMore.addNumberLandline")}
                note={t("settingsMore.addNumberLandlineNote")}
                onClick={() => setOpen("landline")}
              />
            </>
          )}
        </ul>
      )}
      {!hasFreeNumber && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3",
            blockedReason === null && "pt-3",
          )}
        >
          <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">
            {blockedReason === null
              ? t("settingsMore.addNumberNeedsRoom")
              : t("settingsMore.addNumberAllInUse", { reason: blockedReason })}
          </p>
          {plan === "starter" && (
            <Button asChild size="sm" variant="outline">
              <Link href="/settings/billing">
                {t("appShell.teamSeePlans")}
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          )}
        </div>
      )}
      <ProvisionNumberDialog
        country={company.country}
        monthlyPrice={price}
        {...dialog("new")}
      />
      <StartPortDialog country={company.country} {...dialog("transfer")} />
      <StartTextEnableDialog {...dialog("landline")} />
    </SettingsCard>
  );
}

function WayRow({
  id,
  title,
  note,
  onClick,
}: {
  id?: string;
  title: string;
  note: string;
  onClick: () => void;
}) {
  return (
    <li id={id}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-6"
        onClick={onClick}
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          <span className="block text-sm text-muted-foreground">{note}</span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
    </li>
  );
}
