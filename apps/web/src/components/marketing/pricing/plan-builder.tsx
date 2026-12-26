"use client";

/**
 * The /pricing centerpiece (owner ruling 2026-07-07, amendment 13): the REAL
 * interactive plan builder, not static plan cards. Choose Starter or Pro,
 * switch the sellable add-ons on or off, and the receipt column totals
 * it live, computed by plan-math.ts from the product's shared constants
 * (PLAN_PRICING + PLAN_MODULE_CARDS + US_REGISTRATION_FEE_DOLLARS in
 * lib/api/types.ts): zero retyped numbers, zero fake state.
 *
 * - SSR default state: Starter, no add-ons, $29/mo, $58 first month (US).
 *   The server renders that complete receipt, so the page stands without
 *   JavaScript (the controls are progressive enhancement on top).
 * - The one-time US registration fee is ALWAYS its own first-month line,
 *   never rolled into the monthly figure.
 * - regions_ca never appears: plan-math.ts filters to the API's sellable set.
 * - The CTA carries the chosen configuration into signup
 *   (/signup?plan=…&modules=…), so what you built here is what checkout
 *   starts from.
 *
 * Styling is marketing chrome (this is a configurator, not a product embed),
 * so cobalt selection states and the cobalt CTA are correct here (§2); every
 * countable truth is mono (§3). Accessible as a real form: a labelled
 * radiogroup for the plan (arrow keys move between plans), role="switch"
 * buttons for the add-ons, and an aria-live receipt.
 */

import { navCopy } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill } from "@/i18n/marketing/fill";
import { priceCopy } from "@/i18n/marketing/price-copy";
import { pricingCopy } from "@/i18n/marketing/pricing";
import { formatMoney, PLAN_PRICE_CENTS, US_REGISTRATION_FEE_CENTS } from "@loonext/shared";
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  trackPlanBuilderViewed,
  trackPlanModuleToggled,
  trackPlanTierChanged,
} from "@/lib/analytics/events";

import { CtaButton } from "@/components/marketing/fr";
import type { Plan } from "@/app/(marketing)/pricing/pricing-data";
import type { PlanId, PlanModule } from '@/lib/api/types';
import { cn } from "@/lib/utils";

import { useCountry } from "./country-context";
import {
  addonMonthlyDollars,
  DEFAULT_SELECTION,
  firstMonthTotalDollars,
  monthlyTotalDollars,
  SELLABLE_ADDON_CARDS,
  signupHref,
} from "./plan-math";

function InkTick() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="mt-1 size-3.5 shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 8.5 6.5 12 13 4.5"
        fill="none"
        stroke="var(--fr-ink-55)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GreenTick() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="size-4 shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 8.5 6.5 12 13 4.5"
        fill="none"
        stroke="var(--fr-green)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The two-position switch drawn as marketing chrome (cobalt = on). */
function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ease-out",
        on ? "bg-[color:var(--fr-olive)]" : "bg-[color:var(--fr-ink-55)]/25",
      )}
    >
      <span
        className={cn(
          "absolute top-1/2 size-[1.125rem] -translate-y-1/2 rounded-full bg-[color:var(--fr-card)] shadow-[0_1px_2px_rgba(25,27,20,0.2)] transition-[left] duration-200 ease-out",
          on ? "left-[calc(100%-1.375rem)]" : "left-1",
        )}
      />
    </span>
  );
}

export function PlanBuilder({
  plans: plansProp,
  locale = "en",
}: {
  plans: Plan[];
  locale?: MarketingLocale;
}) {
  const copy = pricingCopy(locale);
  const guarantee = priceCopy[locale];
  const { country } = useCountry();
  const [plan, setPlan] = useState<PlanId>(DEFAULT_SELECTION.plan);
  const planRefs = useRef<Partial<Record<PlanId, HTMLButtonElement | null>>>({});
  const [addons, setAddons] = useState<readonly PlanModule[]>(
    DEFAULT_SELECTION.addons,
  );

  // #255: the builder's DENOMINATOR. Without it "arranged a plan and did not
  // commit one" is unmeasurable, and that population is the whole question the
  // issue asks. Once per mount — a re-render is not a fresh consideration.
  useEffect(() => {
    trackPlanBuilderViewed("pricing", DEFAULT_SELECTION.plan, DEFAULT_SELECTION.addons);
  }, []);

  const selection = { plan, addons };
  const audience = country === "ca" ? "cad" : "usd";
  const price = (dollars: number) => formatMoney(Math.round(dollars * 100), "usd", audience, locale);
  const plans = plansProp.map((p) => ({
    ...p,
    price: price(PLAN_PRICE_CENTS.usd[p.id] / 100),
  }));
  const monthly = monthlyTotalDollars(selection);
  const firstMonth = firstMonthTotalDollars(selection);
  const chosenPlan = plans.find((p) => p.id === plan) ?? plans[0];

  function toggleAddon(id: PlanModule) {
    setAddons((current) => {
      const on = !current.includes(id);
      // #255: which module, and which way. A module switched ON and then absent
      // from `plan_selected` is somebody who considered it and decided against
      // it at the price — the most useful pricing signal available, and one the
      // endpoints alone cannot see.
      trackPlanModuleToggled("pricing", id, on);
      return on ? [...current, id] : current.filter((m) => m !== id);
    });
  }

  /** Selecting a tier, which is a price objection when it moves down. */
  function selectPlan(next: PlanId) {
    if (next !== plan) trackPlanTierChanged("pricing", next);
    setPlan(next);
  }

  /**
   * WAI-ARIA radiogroup keyboard behavior: arrows move both the selection and
   * focus (roving tabindex below makes only the checked radio tabbable).
   */
  function onPlanKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      const next: PlanId = plan === "starter" ? "pro" : "starter";
      selectPlan(next);
      planRefs.current[next]?.focus();
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start">
      {/* ------------------------------------------------------------------ */}
      {/* Left column: the two choices.                                       */}
      {/* ------------------------------------------------------------------ */}
      <div>
        <p className="fr-eyebrow text-[color:var(--fr-ink-55)]">
          {copy.builderPlanTitle}
        </p>
        <div
          role="radiogroup"
          aria-label={copy.builderPlanAria}
          className="mt-4 grid gap-4 sm:grid-cols-2"
        >
          {plans.map((p) => {
            const selected = p.id === plan;
            return (
              <button
                key={p.id}
                ref={(el) => {
                  planRefs.current[p.id] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectPlan(p.id)}
                onKeyDown={onPlanKeyDown}
                className={cn(
                  "fr-card flex h-full flex-col p-5 text-left transition-shadow duration-200 ease-out sm:p-6",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]",
                  selected
                    ? "shadow-[inset_0_0_0_2px_var(--fr-olive),var(--fr-shadow-card)]"
                    : "hover:shadow-[inset_0_0_0_2px_var(--fr-frost),var(--fr-shadow-card)]",
                )}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="font-body-mkt text-[1.0625rem] font-bold text-[color:var(--fr-ink)]">
                    {p.name}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-200",
                      selected
                        ? "bg-[color:var(--fr-olive)]"
                        : "bg-[color:var(--fr-frost)]",
                    )}
                  >
                    {selected ? (
                      <svg
                        viewBox="0 0 16 16"
                        className="size-3"
                        focusable="false"
                      >
                        <path
                          d="M3.5 8.5 6.5 11.5 12.5 4.5"
                          fill="none"
                          stroke="var(--fr-on-olive)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : null}
                  </span>
                </span>
                <span className="mt-3 flex items-baseline gap-1.5">
                  <span className="fr-mono-data text-3xl font-medium text-[color:var(--fr-ink)]">
                    {p.price}
                  </span>
                  <span className="text-sm text-[color:var(--fr-ink-55)]">
                    {copy.builderFlatMonthly}
                  </span>
                </span>
                <span className="mt-1 block text-[0.875rem] text-[color:var(--fr-ink-55)]">
                  {p.tagline}
                </span>
                <ul className="mt-4 flex-1 space-y-2">
                  {p.features.map((f) => (
                    <li
                      key={f}
                      className="flex gap-2 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink-70)]"
                    >
                      <InkTick />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-[0.8125rem] text-[color:var(--fr-ink-55)]">
          {copy.builderChangePlans}
        </p>

        {/* #134/D42: the add-on step renders only while something is actually
            sellable. Calling retired into every plan and Canada numbers isn't
            purchasable yet, so today this whole step is hidden — never a
            heading over an empty list. */}
        {SELLABLE_ADDON_CARDS.length > 0 && (
          <>
            <p className="fr-eyebrow mt-10 text-[color:var(--fr-ink-55)]">
              {copy.builderAddonsTitle}
            </p>
            <div className="mt-4 space-y-3">
              {SELLABLE_ADDON_CARDS.map((card) => {
                const on = addons.includes(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="switch"
                    aria-checked={on}
                    onClick={() => toggleAddon(card.id)}
                    className={cn(
                      "fr-card flex w-full items-start gap-4 p-5 text-left transition-shadow duration-200 ease-out",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]",
                      on
                        ? "shadow-[inset_0_0_0_2px_var(--fr-olive),var(--fr-shadow-card)]"
                        : "hover:shadow-[inset_0_0_0_2px_var(--fr-frost),var(--fr-shadow-card)]",
                    )}
                  >
                    <Switch on={on} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="font-body-mkt text-[0.9375rem] font-semibold text-[color:var(--fr-ink)]">
                          {card.label}
                        </span>
                        <span className="fr-mono-data shrink-0 text-[color:var(--fr-ink)]">
                          {card.price}
                          <span className="text-[color:var(--fr-ink-55)]">
                            {copy.addonPerMo}
                          </span>
                        </span>
                      </span>
                      <span className="mt-1 block text-[0.875rem] leading-relaxed text-[color:var(--fr-ink-70)]">
                        {card.blurb}
                        {card.detail ? ` ${card.detail}` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[0.8125rem] text-[color:var(--fr-ink-55)]">
              {copy.builderAddonsNote}
            </p>
          </>
        )}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Right column: the receipt. Live totals, registration fee its own    */}
      {/* first-month line, CTA carrying the configuration.                   */}
      {/* ------------------------------------------------------------------ */}
      <div className="fr-card p-6 sm:p-7 lg:sticky lg:top-24">
        <p className="fr-eyebrow text-[color:var(--fr-ink-55)]">
          {copy.builderReceiptTitle}
        </p>

        <div aria-live="polite">
          <dl className="mt-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[0.9375rem] text-[color:var(--fr-ink)]">
                {chosenPlan.name}
              </dt>
              <dd className="fr-mono-data text-[color:var(--fr-ink)]">
                {chosenPlan.price}{copy.addonPerMo}
              </dd>
            </div>
            {SELLABLE_ADDON_CARDS.filter((card) =>
              addons.includes(card.id),
            ).map((card) => (
              <div
                key={card.id}
                className="flex items-baseline justify-between gap-4"
              >
                <dt className="text-[0.9375rem] text-[color:var(--fr-ink)]">
                  {card.label}
                </dt>
                <dd className="fr-mono-data text-[color:var(--fr-ink)]">
                  + {price(addonMonthlyDollars(card))}{copy.addonPerMo}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-[10px] bg-[color:var(--fr-frost)] px-4 py-3.5">
            <span className="text-[0.9375rem] font-semibold text-[color:var(--fr-ink)]">
              {copy.builderEveryMonth}
            </span>
            <span className="fr-figure text-[color:var(--fr-ink)]">
              {price(monthly)}
              <span className="fr-mono-data ml-1 text-[color:var(--fr-ink-55)]">
                {copy.addonPerMo}
              </span>
            </span>
          </div>

          {/* The one country-specific block. US: the one-time $29 registration
              fee is ALWAYS its own first-month line, never rolled into the
              monthly figure (owner ruling), so the first month is $58 then $29.
              Canada: no registration fee and no carrier wait, so the first
              month equals every month. Base and add-on prices are identical
              either way (USD, plus tax). */}
          {country === "us" ? (
            <dl className="mt-4 space-y-2">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-[0.875rem] text-[color:var(--fr-ink-70)]">
                  {copy.builderRegLine}
                </dt>
                <dd className="fr-mono-data text-[color:var(--fr-ink)]">
                  + {price(US_REGISTRATION_FEE_CENTS.usd / 100)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-[0.875rem] font-semibold text-[color:var(--fr-ink)]">
                  {copy.builderFirstMonth}
                </dt>
                <dd className="fr-mono-data font-medium text-[color:var(--fr-ink)]">
                  {price(firstMonth)}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="mt-4 flex items-start gap-2 rounded-[10px] bg-[color:var(--fr-frost)] px-4 py-3.5">
              <GreenTick />
              <p className="text-[0.875rem] leading-relaxed text-[color:var(--fr-ink)]">
                {copy.builderCaBefore} {price(monthly)}
                {copy.builderCaAfter}
              </p>
            </div>
          )}
        </div>

        {country === "us" ? (
          <p className="mt-3 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink-55)]">
            {copy.builderTaxUs}
          </p>
        ) : (
          <p className="mt-3 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink-55)]">
            {copy.builderTaxCa}
          </p>
        )}

        <CtaButton
          href={appLink(signupHref(selection), locale)}
          className="mt-6 w-full"
          ariaLabel={fill(copy.builderCtaAria, {
            cta: navCopy(locale).ctaPrimary,
            plan: chosenPlan.name,
            price: price(monthly),
          })}
        >
          {navCopy(locale).ctaPrimary}
        </CtaButton>

        <p className="mt-4 flex items-start gap-2 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink)]">
          <GreenTick />
          {country === "us" ? guarantee.guaranteeUs : guarantee.guaranteeCa}
        </p>
      </div>
    </div>
  );
}
