"use client";

import { useT } from "@/i18n/provider";

/** The public page that tells a developer how connections and keys work. */
export function DeveloperGuideLink() {
  const t = useT();
  return (
    <a
      href={t("webhooks.developerGuidePage")}
      target="_blank"
      rel="noreferrer"
      className="inline-block text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
    >
      {t("webhooks.developerGuide")}
    </a>
  );
}
