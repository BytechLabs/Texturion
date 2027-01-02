"use client";

import type { Locale } from "@loonext/shared";

import { DocumentLanguage } from "@/components/marketing/document-language";
import { makeTranslate } from "@/i18n/provider";

/** Our server didn't answer. The link may be fine, so the page says so and offers to try again. */
export function PublicPageDown({ locale }: { locale: Locale }) {
  const t = makeTranslate(locale);
  return (
    <main lang={locale} className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-16">
      <DocumentLanguage locale={locale} />
      <h1 className="text-xl font-semibold tracking-tight">{t("notMe.downTitle")}</h1>
      <button
        type="button"
        onClick={() => { globalThis.location.reload(); }}
        className="mt-8 inline-flex min-h-[52px] items-center justify-center rounded-app-ctrl bg-primary px-6 text-[16px] font-medium text-primary-foreground transition-opacity duration-150 ease-out hover:opacity-90"
      >
        {t("notMe.tryAgain")}
      </button>
    </main>
  );
}
