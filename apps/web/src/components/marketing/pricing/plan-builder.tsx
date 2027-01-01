"use client";

/** The receipt and signup link use the same selection and shared price book.
 * The US registration fee only applies to the first month. */

import { ArrowUpRight, Check } from "lucide-react";
import { navCopy } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";
import { parsePlanIntent } from "@/lib/marketing/plan-intent";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill } from "@/i18n/marketing/fill";
import { pricingCopy } from "@/i18n/marketing/pricing";
import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS, US_REGISTRATION_FEE_CENTS } from "@loonext/shared/public-site";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  trackPlanBuilderViewed,
  trackPlanModuleToggled,
  trackPlanTierChanged,
} from "@/lib/analytics/events";

import { CtaButton } from "@/components/marketing/fr";
import { PhoneArt } from "../phone-art";
import styles from "./builder.module.css";
import type { Plan } from "@/app/(marketing)/pricing/pricing-data";
import type { PlanId, PlanModule } from "@/lib/api/types";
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

// Keep a quote on this history entry. A fresh visit to /pricing still
// starts at the default, even if the visitor explored Pro in another tab.
function currentQuote() {
  const params = new URLSearchParams(window.location.search);
  const plan = parsePlanIntent(params)?.plan ?? DEFAULT_SELECTION.plan;
  const count = Number(params.get("people"));
  const seats = Number.isInteger(count) && count > 0 ? Math.min(count, PLAN_SEATS.pro) : PLAN_SEATS[plan];
  return { plan, seats };
}

function GreenTick() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true" focusable="false">
      <path
        d="M3 8.5 6.5 12 13 4.5"
        fill="none"
        stroke="var(--fr-brand)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
  const { country } = useCountry();
  const [plan, setPlan] = useState<PlanId>(DEFAULT_SELECTION.plan);
  const [seats, setSeats] = useState<number>(PLAN_SEATS[DEFAULT_SELECTION.plan]);
  const sizeId = useId();
  const limitId = useId();
  const fits = seats <= PLAN_SEATS[plan];
  const planRefs = useRef<Partial<Record<PlanId, HTMLButtonElement | null>>>({});
  const [addons, setAddons] = useState<readonly PlanModule[]>(DEFAULT_SELECTION.addons);

  // #255: the builder's DENOMINATOR. Without it "arranged a plan and did not
  // commit one" is unmeasurable, and that population is the whole question the
  // issue asks. Once per mount — a re-render is not a fresh consideration.
  useEffect(() => {
    function restore() {
      const quote = currentQuote();
      setPlan(quote.plan);
      setSeats(quote.seats);
      return quote;
    }
    const initial = restore();
    trackPlanBuilderViewed("pricing", initial.plan, DEFAULT_SELECTION.addons);
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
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
  const monthlyLabel = fill(copy.builderEveryMonth, { plan: chosenPlan.name });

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

  // Comparing prices never changes the requested crew size. A quote that
  // cannot cover the crew offers a switch to Pro before linking to signup.
  function selectPlan(next: PlanId, people = seats) {
    if (next !== plan) trackPlanTierChanged("pricing", next);
    setPlan(next);
    setSeats(people);

    const url = new URL(window.location.href);
    url.searchParams.set("plan", next);
    url.searchParams.set("people", String(people));
    url.searchParams.set("market", country);
    window.history.replaceState(null, "", url);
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
    <div className={styles.builder}>
      <div className={styles.inputs}>
        <div className={styles.headcount}>
          <label htmlFor={sizeId}>{copy.crewSize}</label>
          <input
            id={sizeId}
            type="range"
            min={1}
            max={PLAN_SEATS.pro}
            step={1}
            value={seats}
            aria-valuetext={`${seats} ${seats === 1 ? copy.person : copy.people}`}
            onChange={(event) => {
              const count = event.currentTarget.valueAsNumber;
              selectPlan(count <= PLAN_SEATS.starter ? "starter" : "pro", count);
            }}
            className="frn-focus"
          />
          <span aria-hidden>{seats}</span>
        </div>
        <p className="sr-only">{copy.builderPlanTitle}</p>
        <div role="radiogroup" aria-label={copy.builderPlanAria} className={styles.plans}>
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
                className={styles.tier}
              >
                <PhoneArt name={p.id === "starter" ? "key-star" : "key-hash"} className={styles.key} />
                <span className={styles.name}>{p.name}</span>
                <span className={styles.details}>
                  {p.features.map((feature) => (
                    <span key={feature}>{feature}</span>
                  ))}
                </span>
                <span className={styles.amount}>
                  <strong>{p.price}</strong>
                  {copy.builderFlatMonthly}
                </span>
                <span className={styles.tick} aria-hidden="true">
                  {selected && <Check size={19} strokeWidth={2.4} />}
                </span>
              </button>
            );
          })}
        </div>

        {/* #134/D42: the add-on step renders only while something is actually
            sellable. Calling retired into every plan and Canada numbers isn't
            purchasable yet, so today this whole step is hidden — never a
            heading over an empty list. */}
        {SELLABLE_ADDON_CARDS.length > 0 && (
          <>
            <p className="fr-eyebrow mt-10 text-[color:var(--fr-ink-55)]">{copy.builderAddonsTitle}</p>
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
                        ? "bg-[color:var(--fr-frost)] shadow-[inset_0_0_0_2px_var(--fr-olive)]"
                        : "shadow-[inset_0_0_0_1px_var(--fr-ink-55)] hover:bg-[color:var(--fr-frost)]",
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
                          <span className="text-[color:var(--fr-ink-55)]">{copy.addonPerMo}</span>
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
            <p className="mt-4 text-[0.9375rem] text-[color:var(--fr-ink-70)]">{copy.builderAddonsNote}</p>
          </>
        )}
      </div>

      {/* Only US accounts have a registration fee. Lead with the total
          due and separate the recurring charge from the one-time fee. */}
      <div className={styles.receipt}>
        <dl aria-live="polite" aria-atomic="true">
          <div className={styles.total}>
            <dt>{country === "us" ? copy.builderFirstMonth : monthlyLabel}</dt>
            <dd key={country + plan}>{price(country === "us" ? firstMonth : monthly)}</dd>
          </div>
          {country === "us" && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[color:var(--fr-on-inverse-70)]">{monthlyLabel}</dt>
              <dd className="font-medium whitespace-nowrap">{chosenPlan.price}</dd>
            </div>
          )}
          {SELLABLE_ADDON_CARDS.filter((card) => addons.includes(card.id)).map((card) => (
            <div key={card.id} className="flex items-baseline justify-between gap-4">
              <dt className="text-[color:var(--fr-on-inverse-70)]">{card.label}</dt>
              <dd className="font-medium whitespace-nowrap">
                + {price(addonMonthlyDollars(card))}
                {copy.addonPerMo}
              </dd>
            </div>
          ))}
          {country === "us" && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[color:var(--fr-on-inverse-70)]">{copy.builderRegLine}</dt>
              <dd className="font-medium whitespace-nowrap">
                + {price(US_REGISTRATION_FEE_CENTS.usd / 100)}
              </dd>
            </div>
          )}
        </dl>

        <p className={styles.tax}>{copy.builderTax}</p>

        {fits ? (
          <CtaButton
            href={appLink(signupHref(selection), locale)}
            className="mt-6 w-full gap-2 px-3 text-base whitespace-normal sm:gap-4 sm:px-6 focus-visible:outline-[color:var(--fr-on-inverse)]"
            ariaLabel={fill(copy.builderCtaAria, {
              cta: navCopy(locale).ctaPrimary,
              plan: chosenPlan.name,
              price: price(monthly),
            })}
          >
            {navCopy(locale).ctaPrimary}
            <ArrowUpRight size={22} strokeWidth={1.7} aria-hidden />
          </CtaButton>
        ) : (
          <>
            <p id={limitId} role="status" className="mt-5 font-semibold">
              {fill(copy.starterLimit, { limit: String(PLAN_SEATS.starter) })}
            </p>
            <button
              type="button"
              aria-describedby={limitId}
              className="flex cursor-pointer items-center gap-2 rounded-full text-center focus-visible:outline-2 focus-visible:outline-offset-2"
              onClick={() => {
                selectPlan("pro");
                planRefs.current.pro?.focus();
              }}
            >
              {fill(copy.comparePro, { count: String(seats) })}
            </button>
          </>
        )}

        <p className={styles.cancellation}>
          <GreenTick />
          {copy.builderCancel}
        </p>
      </div>
    </div>
  );
}
