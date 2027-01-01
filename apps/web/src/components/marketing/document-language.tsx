"use client";

import { useEffect } from "react";

import type { MarketingLocale } from "@/i18n/marketing/footer";

// Quotes, payments and job photos use the recipient's language, which
// becomes known after opening their individual link. The marketing site
// already sets the language in each route group's root document.
export function DocumentLanguage({ locale }: { locale: MarketingLocale }) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return null;
}
