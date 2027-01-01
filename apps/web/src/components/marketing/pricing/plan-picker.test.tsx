// @vitest-environment happy-dom

import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS, US_REGISTRATION_FEE_CENTS } from "@loonext/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { plansFor } from "@/app/(marketing)/pricing/pricing-data";
import { appLink } from "@/lib/marketing/site";

import { COUNTRY_STORAGE_KEY } from "../country/country-storage";
import { CountrySelector } from "../country/country-selector";
import { CountryProvider } from "./country-context";
import { PlanBuilder } from "./plan-builder";

vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
}));

vi.mock("@/lib/analytics/events", () => ({
  trackPlanBuilderViewed: vi.fn(),
  trackPlanTierChanged: vi.fn(),
}));

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(COUNTRY_STORAGE_KEY);
  window.history.replaceState(null, "", "/");
});

describe.each(["en", "fr-CA"] as const)("plan picker in %s", (locale) => {
  it("restores the quoted plan from the same history entry on return from signup", () => {
    window.history.replaceState(null, "", "/pricing?source=site#build");
    const picker = () =>
      render(
        <CountryProvider initialCountry="us">
          <PlanBuilder plans={plansFor("usd", locale)} locale={locale} />
        </CountryProvider>,
      );
    const initial = picker();
    const entries = window.history.length;
    const seats = String(PLAN_SEATS.pro);
    fireEvent.change(screen.getByRole("slider"), { target: { value: seats } });
    expect(window.history).toHaveLength(entries);
    expect(window.location.hash).toBe("#build");
    expect(new URLSearchParams(window.location.search).get("source")).toBe("site");
    expect(new URLSearchParams(window.location.search).get("market")).toBe("us");
    initial.unmount();
    picker();
    expect(screen.getByRole<HTMLInputElement>("slider").value).toBe(seats);
    expect(screen.getAllByRole("radio")[1].getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("link").getAttribute("href")).toBe(appLink("/signup?plan=pro", locale));
  });

  it("opens the quoted market without overwriting a colleague's country", () => {
    const path = locale === "en" ? "/pricing" : "/fr/tarifs";
    const market = locale === "en" ? "ca" : "us";
    const stored = market === "ca" ? "us" : "ca";
    window.localStorage.setItem(COUNTRY_STORAGE_KEY, stored);
    window.history.replaceState(null, "", `${path}?plan=pro&people=7&market=${market}#build`);
    const { container } = render(
      <CountryProvider initialCountry={stored} locale={locale}>
        <CountrySelector fullLabels locale={locale} />
        <PlanBuilder plans={plansFor("usd", locale)} locale={locale} />
      </CountryProvider>,
    );
    const [us, ca] = screen.getAllByRole("radio");
    const total = () => container.querySelector("dl dd")?.textContent;
    const fee = US_REGISTRATION_FEE_CENTS.usd;
    const { pro } = PLAN_PRICE_CENTS.usd;
    const expected = (country: "us" | "ca") =>
      formatMoney(pro + (country === "us" ? fee : 0), "usd", country === "ca" ? "cad" : "usd", locale);
    expect(total()).toBe(expected(market));
    expect(screen.getByRole("link").getAttribute("href")).toBe(appLink("/signup?plan=pro", locale));
    expect(window.localStorage.getItem(COUNTRY_STORAGE_KEY)).toBe(stored);
    fireEvent.click(stored === "ca" ? ca : us);
    expect(total()).toBe(expected(stored));
    expect(new URLSearchParams(window.location.search).get("market")).toBe(stored);
    expect(window.location.hash).toBe("#build");
    expect(screen.getByRole<HTMLInputElement>("slider").value).toBe("7");
    fireEvent.click(market === "ca" ? ca : us);
    expect(total()).toBe(expected(market));
    expect(window.localStorage.getItem(COUNTRY_STORAGE_KEY)).toBe(market);
  });

  it("keeps a larger crew when comparing Starter and returns to Pro before signup", () => {
    window.history.replaceState(null, "", "/pricing?plan=starter&people=9");
    render(
      <CountryProvider initialCountry="ca">
        <PlanBuilder plans={plansFor("usd", locale)} locale={locale} />
      </CountryProvider>,
    );
    const slider = screen.getByRole<HTMLInputElement>("slider");
    const [starter, pro] = screen.getAllByRole("radio");
    expect(slider.value).toBe("9");
    expect(starter.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(String(PLAN_SEATS.starter));
    fireEvent.click(screen.getByRole("button", { name: /Pro.*9/ }));
    expect(slider.value).toBe("9");
    expect(document.activeElement).toBe(pro);
    expect(screen.getByRole("link").getAttribute("href")).toBe(appLink("/signup?plan=pro", locale));
    fireEvent.click(starter);
    expect(slider.value).toBe("9");
    expect(screen.queryByRole("link")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("people")).toBe("9");
  });

  it("keeps crew size, selected tier, first bill and signup link in sync", () => {
    const { container } = render(
      <CountryProvider initialCountry="us">
        <PlanBuilder plans={plansFor("usd", locale)} locale={locale} />
      </CountryProvider>,
    );
    const size = screen.getByRole<HTMLInputElement>("slider");
    const [starter, pro] = screen.getAllByRole("radio");
    const receipt = container.querySelector('[aria-live="polite"]');
    const signup = screen.getByRole("link");
    expect(size.value).toBe(String(PLAN_SEATS.starter));
    expect(size.max).toBe(String(PLAN_SEATS.pro));
    const firstMonth = (id: "starter" | "pro") =>
      formatMoney(PLAN_PRICE_CENTS.usd[id] + US_REGISTRATION_FEE_CENTS.usd, "usd", "usd", locale);

    fireEvent.change(size, { target: { value: String(PLAN_SEATS.starter + 1) } });
    expect(pro.getAttribute("aria-checked")).toBe("true");
    expect(receipt?.querySelector("dd")?.textContent).toBe(firstMonth("pro"));
    expect(signup.getAttribute("href")).toBe(appLink("/signup?plan=pro", locale));

    fireEvent.keyDown(pro, { key: "ArrowLeft" });
    expect(starter.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(starter);
    expect(size.value).toBe(String(PLAN_SEATS.starter + 1));
    expect(receipt?.querySelector("dd")?.textContent).toBe(firstMonth("starter"));
    expect(screen.queryByRole("link")).toBeNull();

    fireEvent.change(size, { target: { value: "1" } });
    expect(screen.getByRole("link").getAttribute("href")).toBe(appLink("/signup?plan=starter", locale));
    fireEvent.click(pro);
    expect(size.value).toBe("1");
    expect(pro.getAttribute("aria-checked")).toBe("true");
  });
});
