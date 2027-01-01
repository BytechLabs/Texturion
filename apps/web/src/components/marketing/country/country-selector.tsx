"use client";

/** One market selection shared by the header, home page and plan builder. */

import { clsx } from "clsx";
import { useRef } from "react";
import type { KeyboardEvent } from "react";

import { navCopy } from "@/i18n/marketing/nav";
import type { NavCopyLocale } from "@/i18n/marketing/nav";

import { useCountry } from "./country-context";
import type { Country } from "./country-context";

const countries = ["us", "ca"] as const;

export function CountrySelector({
  className,
  fullLabels = false,
  locale = "en",
}: {
  className?: string;
  fullLabels?: boolean;
  locale?: NavCopyLocale;
}) {
  const copy = navCopy(locale);
  const { country, setCountry } = useCountry();
  // Roving tabindex (WAI-ARIA radiogroup): only the checked radio is tabbable;
  // arrows move both selection and focus. Refs let us focus the sibling.
  const refs = useRef<Partial<Record<Country, HTMLButtonElement | null>>>({});

  function select(next: Country) {
    setCountry(next);
    refs.current[next]?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      select(country === "us" ? "ca" : "us");
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={copy.countryLabel}
      className={clsx(
        "inline-flex items-center rounded-full bg-[color:var(--fr-frost)] p-0.5",
        className,
      )}
    >
      {countries.map((id) => {
        const selected = id === country;
        const label = id === "us" ? copy.countryUS : copy.countryCanada;
        const short = id === "us" ? copy.countryUSShort : "CA";
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => select(id)}
            onKeyDown={onKeyDown}
            className={clsx(
              "frn-focus font-body-mkt inline-flex items-center justify-center rounded-full font-semibold transition-colors duration-200 ease-out",
              // Target size floor 24px (WCAG 2.5.8 AA) even in the compact bar.
              fullLabels
                ? "min-h-11 flex-1 whitespace-nowrap px-4 py-2 text-center text-sm"
                : "min-h-6 px-2.5 py-1 text-xs leading-none",
              selected
                ? "bg-[color:var(--fr-olive)] text-[color:var(--fr-on-olive)]"
                : "text-[color:var(--fr-ink-70)] hover:text-[color:var(--fr-ink)]",
            )}
          >
            {fullLabels ? (
              label
            ) : (
              // Named "US, United States": it starts with the letters a voice-control user sees (WCAG 2.5.3).
              <>
                {short}
                <span className="sr-only">, {label}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
