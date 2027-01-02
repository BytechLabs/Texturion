"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";

import { DEFAULT_LOCALE, isLocale, SUPPORT_EMAIL } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { DocumentLanguage } from "@/components/marketing/document-language";
import { publicEnv } from "@/env";
import { makeTranslate } from "@/i18n/provider";

export interface NotMeView {
  locale: string;
  company_name: string;
  is_closed: boolean;
  /** When changes are stopped already, until when. */
  stopped_until: string | null;
}

const BUTTON =
  "mt-8 inline-flex min-h-[52px] w-full items-center justify-center rounded-app-ctrl bg-primary px-6 text-[16px] font-medium text-primary-foreground transition-opacity duration-150 ease-out hover:opacity-90 disabled:opacity-60";

/** A sentence of ours, with the support address in it as a link. */
function WithSupportLink({ text }: { text: string }) {
  const [before, after] = text.split(SUPPORT_EMAIL);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <a href={`mailto:${SUPPORT_EMAIL}`} className="text-foreground underline underline-offset-4">
        {SUPPORT_EMAIL}
      </a>
      {after}
    </>
  );
}

/**
 * The page behind "This wasn't me" (D331). Opening it changes nothing, because mail programs
 * open links by themselves. The press does.
 */
export function NotMePage({
  token,
  link,
  readerLocale = DEFAULT_LOCALE,
}: {
  token: string;
  link: NotMeView | null | "down";
  /** For a page with no workspace to speak for. */
  readerLocale?: Locale;
}) {
  const [view, setView] = useState(link === "down" ? null : link);
  const [state, setState] = useState<"idle" | "sending" | "failed" | "old">("idle");
  const isDown = link === "down";
  const heading = useRef<HTMLHeadingElement>(null);
  const locale = isLocale(view?.locale) ? view.locale : readerLocale;
  const t = makeTranslate(locale);
  const hasChanged = state === "old" || (!isDown && view !== link);
  useLayoutEffect(() => {
    if (hasChanged) heading.current?.focus();
  }, [hasChanged]);

  async function stop() {
    setState("sending");
    const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
    try {
      const response = await fetch(`${base}/not-me/${encodeURIComponent(token)}`, { method: "POST" });
      if (response.ok) {
        setView((await response.json()) as NotMeView);
        setState("idle");
      } else {
        setState(response.status === 404 ? "old" : "failed");
      }
    } catch {
      setState("failed");
    }
  }

  let title: string;
  let details: string[];
  if (isDown) {
    title = t("notMe.downTitle");
    details = [t("notMe.downDetail")];
  } else if (!view || state === "old") {
    title = t("notMe.oldTitle");
    details = [t("notMe.oldDetail", { email: SUPPORT_EMAIL })];
  } else if (view.stopped_until) {
    title = t("notMe.stoppedTitle", { until: view.stopped_until });
    details = [t("notMe.stoppedDetail"), t("notMe.checkTeam")];
  } else {
    title = t("notMe.title", { business: view.company_name });
    details = [t("notMe.detail"), t("notMe.endsNewWaysIn"), t(view.is_closed ? "notMe.staysClosed" : "notMe.customersReachYou")];
  }
  const isStopped = Boolean(view?.stopped_until) && state !== "old";
  const canStop = view !== null && state !== "old" && !view.stopped_until;

  return (
    <main lang={locale} className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-16">
      <DocumentLanguage locale={locale} />
      {isStopped && <Lock className="mb-4 size-10" strokeWidth={1.75} aria-hidden />}
      <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        {title}
      </h1>
      {details.map((detail) => (
        <p key={detail} className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          <WithSupportLink text={detail} />
        </p>
      ))}
      {isDown && (
        <button type="button" className={BUTTON} onClick={() => { globalThis.location.reload(); }}>
          {t("notMe.tryAgain")}
        </button>
      )}
      {canStop && (
        <button type="button" className={BUTTON} disabled={state === "sending"} onClick={() => { void stop(); }}>
          {t(state === "sending" ? "notMe.stopping" : "notMe.stop")}
        </button>
      )}
      {state === "failed" && (
        <p role="alert" className="mt-4 text-[15px] text-destructive">
          {t("notMe.failed")}
        </p>
      )}
      {isStopped && (
        <>
          <Link href="/reset-password" className={BUTTON}>
            {t("notMe.newPassword")}
          </Link>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            <WithSupportLink text={t("notMe.missing", { email: SUPPORT_EMAIL })} />
          </p>
        </>
      )}
    </main>
  );
}
