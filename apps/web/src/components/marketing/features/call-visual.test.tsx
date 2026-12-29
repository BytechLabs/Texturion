// @vitest-environment happy-dom
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { callsCopy } from "@/i18n/marketing/calls";
import { fill } from "@/i18n/marketing/fill";

import { ProductScreen } from "../product-screen";
import { CallExample, CallHistory, TeamPhones } from "./call-visual";

afterEach(cleanup);

describe.each(["en", "fr-CA"] as const)("a shared call in %s", (locale) => {
  it("stops the other phones, records one answer in the shared history and resets", () => {
    const copy = callsCopy(locale);
    const ui = render(
      <CallExample>
        <TeamPhones label="Example" locale={locale} />
        <CallHistory locale={locale}>
          <ProductScreen
            name={locale === "fr-CA" ? "call-history-fr" : "call-history"}
            alt={copy.history}
            locale={locale}
          />
        </CallHistory>
      </CallExample>,
    );
    const history = within(ui.getByRole("list"));
    const capture = history.getByRole("img", { name: copy.history });
    expect(capture.getAttribute("src")).toBe(
      `/site/screens/call-history${locale === "fr-CA" ? "-fr" : ""}.webp`,
    );
    const baseline = history.getAllByRole("listitem").length;
    for (const name of ["Sam", "Alex", "Dale"]) {
      expect(ui.getAllByRole("button")).toHaveLength(3);
      fireEvent.click(ui.getByRole("button", { name: fill(copy.answer, { name }) }));
      expect(ui.getAllByRole("button")).toHaveLength(1);
      expect(ui.getByRole("status").textContent).toBe(fill(copy.pickedUpStatus, { name }));
      expect(history.getAllByRole("listitem")).toHaveLength(baseline + 1);
      expect(history.getByText(fill(copy.pickedUp, { name }))).toBeDefined();
      fireEvent.click(ui.getByRole("button", { name: copy.replay }));
      expect(history.getAllByRole("listitem")).toHaveLength(baseline);
      expect(ui.getByRole("status").textContent).toBe(copy.visualIncoming);
    }
  });
});
