/** @vitest-environment happy-dom */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { Footer } from "./footer";

const { prefetchByHref } = vi.hoisted(() => ({
  prefetchByHref: new Map<string, boolean | null | undefined>(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch,
    children,
    className,
  }: {
    href: string;
    prefetch?: boolean | null;
    children: React.ReactNode;
    className?: string;
  }) => {
    prefetchByHref.set(href, prefetch);
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  },
}));


afterEach(() => {
  cleanup();
  prefetchByHref.clear();
});

describe("the footer's columns", () => {
  it.each<MarketingLocale>(["en", "fr-CA"])("list no page twice in %s", (locale) => {
    const { container } = render(<Footer locale={locale} />);
    const pages = [...container.querySelectorAll("ul a")].map((a) => a.getAttribute("href"));
    expect(pages.length).toBeGreaterThan(20);
    expect(pages.filter((href, i) => pages.indexOf(href) !== i)).toEqual([]);
  });
});

describe("the footer's status link", () => {
  // The router keeps a prefetched static page for 30 minutes (next.config.ts
  // staleTimes), which would show an incident line that long after it changed.
  it("is never prefetched, in either language", () => {
    render(<Footer />);
    expect(prefetchByHref.get("/status")).toBe(false);
    cleanup();
    render(<Footer locale="fr-CA" />);
    expect(prefetchByHref.get("/fr/etat-du-service")).toBe(false);
  });

  it("leaves every other footer link on the default prefetch", () => {
    render(<Footer />);
    expect(prefetchByHref.get("/pricing")).toBeUndefined();
    expect(prefetchByHref.size).toBeGreaterThan(10);
  });
});
