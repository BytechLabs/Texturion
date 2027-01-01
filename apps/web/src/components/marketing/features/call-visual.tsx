"use client";

import { avatarInitials } from "@loonext/shared/public-site";
import { Phone, PhoneIncoming, RotateCcw } from "lucide-react";
import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { callsCopy } from "@/i18n/marketing/calls";
import { fill } from "@/i18n/marketing/fill";
import type { MarketingLocale } from "@/i18n/marketing/footer";

import { PhoneArt } from "../phone-art";
import styles from "./call.module.css";

const caller = "Ray Delgado";
const crew = ["Alex", "Sam", "Dale"] as const;
type Member = (typeof crew)[number];
type Example = { answered: Member | null; pick: (name: Member | null) => void };
const Call = createContext<Example | null>(null);

// A single example feeds the three devices and the team's actual call row layout.
export function CallExample({ children }: { children: ReactNode }) {
  const [answered, setAnswered] = useState<Member | null>(null);
  const value = useMemo(() => ({ answered, pick: setAnswered }), [answered]);
  return <Call.Provider value={value}>{children}</Call.Provider>;
}

export function TeamPhones({ label, locale }: { label: string; locale: MarketingLocale }) {
  const copy = callsCopy(locale);
  const { answered, pick } = useContext(Call)!;
  return (
    <div className={styles.stage} role="group" aria-label={label}>
      <PhoneArt name="call-cord" className={styles.wire} />
      {crew.map((name) => {
        const active = name === answered;
        const quiet = answered !== null && !active;
        const phone = fill(copy.phone, { name });
        return (
          <div key={name} className={styles.line} data-quiet={quiet}>
            <div className={styles.bar}>
              <div>
                <strong>{caller}</strong>
                <span>{answered ? fill(copy.pickedUp, { name: answered }) : copy.visualIncoming}</span>
              </div>
              {quiet ? (
                <span className={styles.stopped}>{phone}</span>
              ) : (
                <>
                  <button
                    type="button"
                    className="noscript:hidden"
                    onClick={() => pick(active ? null : name)}
                  >
                    {active ? <RotateCcw aria-hidden /> : <Phone aria-hidden fill="currentColor" />}
                    {active ? copy.replay : fill(copy.answer, { name })}
                  </button>
                  <span className="hidden noscript:inline">{phone}</span>
                </>
              )}
            </div>
          </div>
        );
      })}
      <span role="status" className="sr-only">
        {answered ? fill(copy.pickedUpStatus, { name: answered }) : copy.visualIncoming}
      </span>
    </div>
  );
}

/** One call in the list (calls/call-row.tsx). */
function CallLine({ name, time, outcome }: { name: string; time: string; outcome: string }) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <span
        aria-hidden
        className="grid size-[38px] shrink-0 place-items-center rounded-xl bg-app-tint text-[13px] font-semibold text-app-olive-deep"
      >
        {avatarInitials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="text-[14px] font-medium text-app-ink">{name}</span>
          <span className="text-[12px] tabular-nums text-app-muted">{time}</span>
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-[12.5px] text-app-muted">
          <PhoneIncoming className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          {outcome}
        </p>
      </div>
    </li>
  );
}

export function CallHistory({ locale, children }: { locale: MarketingLocale; children: ReactNode }) {
  const { answered } = useContext(Call)!;
  const copy = callsCopy(locale);
  return (
    <ul className="divide-y divide-app-line bg-app-paper">
      {answered && (
        <CallLine name={caller} time={copy.justNow} outcome={fill(copy.pickedUp, { name: answered })} />
      )}
      <li>{children}</li>
    </ul>
  );
}
