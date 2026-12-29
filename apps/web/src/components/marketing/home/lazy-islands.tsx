"use client";

import type { ReactNode } from "react";

import { LazyIsland } from "@/components/marketing/ui/lazy-island";
import type { MarketingLocale } from "@/i18n/marketing/footer";

export function LazyMissedTextCalculator({
  fallback,
  locale = "en",
}: {
  fallback: ReactNode;
  locale?: MarketingLocale;
}) {
  return (
    <LazyIsland
      fallback={fallback}
      load={() =>
        import("@/components/marketing/interactive/missed-text-calculator").then((m) => ({
          default: m.MissedTextCalculator,
        }))
      }
      componentProps={{ locale }}
    />
  );
}
