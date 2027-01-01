import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import MarketingLayout from "@/app/(marketing)/layout";
import MarketingFrLayout from "@/app/(marketing-fr)/layout";
import { RootDocument } from "@/app/root-document";

vi.mock("next/font/local", () => ({ default: () => ({ variable: "inter-face" }) }));
vi.mock("@/env", () => ({}));
vi.mock("@/components/first-touch-capture", () => ({ FirstTouchCapture: () => null }));
vi.mock("@/components/referral-capture", () => ({ ReferralCapture: () => null }));
vi.mock("@/app/providers", () => ({
  Providers: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./shell", () => ({
  MarketingShell: ({ locale }: { locale: string }) => <main lang={locale} />,
}));

describe.each([
  ["en", MarketingLayout],
  ["fr-CA", MarketingFrLayout],
] as const)("the %s public document", (locale, Layout) => {
  const html = renderToStaticMarkup(<Layout>Page</Layout>);

  it("declares the same language on the document and the frame before JavaScript", () => {
    expect(html).toContain(`<html lang="${locale}"`);
    expect(html).toContain(`<main lang="${locale}"`);
  });

  it("leaves font selection to the marketing frame", () => {
    expect(html).not.toContain("inter-face");
  });
});

it("keeps the document font for other route groups", () => {
  expect(renderToStaticMarkup(<RootDocument>Account</RootDocument>)).toContain("inter-face");
});
