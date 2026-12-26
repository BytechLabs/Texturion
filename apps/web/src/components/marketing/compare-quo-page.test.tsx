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
