import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { CompareQuoPageBody } from "./compare-quo-page";

it.each([
  { locale: "en", self: "/compare/quo", signup: "/signup?plan=pro" },
  { locale: "fr-CA", self: "/fr/comparer/quo", signup: "/signup?plan=pro&amp;lang=fr-CA" },
] as const)(
  "sends the $locale Quo comparison to the Pro signup, never back to itself",
  ({ locale, self, signup }) => {
    const html = renderToStaticMarkup(<CompareQuoPageBody locale={locale} />);
    expect(html).toContain(`href="${signup}"`);
    expect(html).not.toContain(`href="${self}"`);
  },
);

it("names both products beside their values, for the stacked rows on a phone", () => {
  const html = renderToStaticMarkup(<CompareQuoPageBody />);
  const rows = html.match(/role="rowheader"/g)?.length ?? 0;
  expect(rows).toBeGreaterThan(0);
  for (const name of ["Loonext Starter", "Quo Starter"]) {
    expect(html.match(new RegExp(`md:hidden">${name}<`, "g"))).toHaveLength(rows);
  }
});
