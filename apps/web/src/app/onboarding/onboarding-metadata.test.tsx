import { describe, expect, it, vi } from "vitest";
import BusinessTitleLayout, {
  generateMetadata as businessMetadata,
} from "./business/layout";
import { metadata as onboardingMetadata } from "./layout";
import NameTitleLayout, { generateMetadata as nameMetadata } from "./name/layout";
import NumberTitleLayout, { generateMetadata as numberMetadata } from "./number/layout";
import PlanTitleLayout, { generateMetadata as planMetadata } from "./plan/layout";
import PortTitleLayout, { generateMetadata as portMetadata } from "./port/layout";
import SettingUpTitleLayout, {
  generateMetadata as settingUpMetadata,
} from "./setting-up/layout";
import TextingTitleLayout, {
  generateMetadata as textingMetadata,
} from "./texting/layout";

// The onboarding group layout pulls in the app shell providers and the shared
// gate header; we only assert its static `metadata`, so stub those imports to
// keep this a node-only unit test (the default component is never rendered).
vi.mock("@/components/shell/gate-header", () => ({ GateHeader: () => null }));
vi.mock("./session-gate", () => ({
  OnboardingSessionGate: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("../app-providers", () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("../root-document", () => ({ metadata: {} }));

describe("onboarding group metadata", () => {
  it("is noindex and gives the dispatcher a default title", () => {
    expect(onboardingMetadata.robots).toEqual({ index: false, follow: false });
    expect(onboardingMetadata.title).toEqual({
      default: "Get started · Loonext",
      template: "%s · Loonext",
    });
  });
});

describe("per-step onboarding tab titles", () => {
  it("names each wizard step and inherits robots (no override)", async () => {
    await expect(nameMetadata()).resolves.toEqual({ title: "Your business name" });
    await expect(numberMetadata()).resolves.toEqual({ title: "Your business number" });
    await expect(businessMetadata()).resolves.toEqual({ title: "About your business" });
    await expect(textingMetadata()).resolves.toEqual({ title: "How you'll text" });
    await expect(planMetadata()).resolves.toEqual({ title: "Choose your plan" });
    await expect(settingUpMetadata()).resolves.toEqual({ title: "Setting up your number" });
    await expect(portMetadata()).resolves.toEqual({ title: "Port your number" });
  });

  it("renders children untouched (metadata-only segment layouts)", () => {
    const child = "step" as unknown as React.ReactNode;
    expect(NameTitleLayout({ children: child })).toBe(child);
    expect(NumberTitleLayout({ children: child })).toBe(child);
    expect(BusinessTitleLayout({ children: child })).toBe(child);
    expect(TextingTitleLayout({ children: child })).toBe(child);
    expect(PlanTitleLayout({ children: child })).toBe(child);
    expect(SettingUpTitleLayout({ children: child })).toBe(child);
    expect(PortTitleLayout({ children: child })).toBe(child);
  });
});
