"use client";

import { useSelectedLayoutSegments } from "next/navigation";

/**
 * Both marketing layouts sit at the root. Their segments identify the page
 * even on the blog host, where the address bar shows / for the /blog route.
 */
export function useMarketingPath(): string | null {
  const segments = useSelectedLayoutSegments();
  return segments == null ? null : `/${segments.join("/")}`;
}
