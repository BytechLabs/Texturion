"use client";

import Link from "next/link";

import { twinOf } from "@/lib/marketing/translated-pages";

import { useMarketingPath } from "./use-marketing-path";

/** Both the directory and the footer offer the translation of this page only. */
export function LanguageSwitch() {
  const path = useMarketingPath();
  const twin = path && twinOf(path);
  if (!twin) return null;

  return (
    <Link
      href={twin.path}
      // `lang` on the link itself, because the label is in the OTHER language:
      // without it a screen reader says "Français" with an English voice, which
      // is the one word on the page that has to be pronounced correctly to be
      // useful. `hrefLang` tells the browser the same about the destination.
      lang={twin.locale}
      hrefLang={twin.locale}
      className="frf-link font-body-mkt text-sm underline underline-offset-4"
    >
      {twin.locale === "fr-CA" ? "Français" : "English"}
    </Link>
  );
}
