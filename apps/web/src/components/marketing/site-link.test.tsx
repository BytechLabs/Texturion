import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SITE_URL } from "@/lib/marketing/site";

import { SiteLink, SiteLinks } from "./site-link";

const route = { segments: ["blog"] };
vi.mock(import("next/navigation"), () => ({
  useSelectedLayoutSegments: () => route.segments,
}));

function link(segments: string[], href: string) {
  route.segments = segments;
  return renderToStaticMarkup(
    <SiteLinks>
      <SiteLink href={href}>Read</SiteLink>
    </SiteLinks>,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("links shared with the blog", () => {
  it("links straight to the site from the blog index and articles on a separate host", () => {
    vi.stubEnv("NEXT_PUBLIC_BLOG_ORIGIN", "https://blog.loonext.com");
    expect(link(["blog"], "/")).toContain(`href="${SITE_URL}"`);
    expect(link(["blog", "slug"], "/pricing?market=ca")).toContain(
      `href="${SITE_URL}/pricing?market=ca"`,
    );
    expect(link(["blog"], "/features/calls")).toContain(`href="${SITE_URL}/features/calls"`);
    for (const href of ["/blog", "/blog/slug", "#inbox", "https://app.loonext.com/signup"]) {
      expect(link(["blog", "slug"], href)).toContain(`href="${href}"`);
    }
  });

  it("keeps local links on ordinary pages and single-host previews", () => {
    vi.stubEnv("NEXT_PUBLIC_BLOG_ORIGIN", "https://blog.loonext.com");
    expect(link([], "/pricing")).toContain('href="/pricing"');
    expect(link(["fr"], "/fr/tarifs")).toContain('href="/fr/tarifs"');
    vi.stubEnv("NEXT_PUBLIC_BLOG_ORIGIN", "");
    expect(link(["blog"], "/pricing")).toContain('href="/pricing"');
  });
});
