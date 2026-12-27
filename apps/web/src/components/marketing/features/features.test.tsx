/** The pictures on the feature pages, the frames they sit in, and what search engines are told. */

import { requireString } from "../../../lib/api/test-support";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  metadata as businessNumberMetadata,
} from "@/app/(marketing)/features/business-number/page";
import { metadata as canadaMetadata } from "@/app/(marketing)/canada/page";
import {
  metadata as complianceMetadata,
} from "@/app/(marketing)/features/compliance/page";
import {
  metadata as sharedInboxMetadata,
} from "@/app/(marketing)/features/shared-inbox/page";
import {
  metadata as templatesMetadata,
} from "@/app/(marketing)/features/templates-and-tags/page";
import { BrowserFrame } from "@/components/marketing/frame/browser-frame";
import { PhoneFrame } from "@/components/marketing/frame/phone-frame";
import { CompliancePageBody } from "../compliance-page";
import { ConsentVisual } from "./consent-visual";
import { InboxListVisual } from "./inbox-list-visual";
import { OptOutVisual } from "./opt-out-visual";
import { QuietHoursVisual } from "./quiet-hours-visual";
import { QuotesVisual } from "./quotes-visual";

const EMBEDS: Record<string, string> = {
  inbox: renderToStaticMarkup(<InboxListVisual />),
  consent: renderToStaticMarkup(<ConsentVisual />),
  optOut: renderToStaticMarkup(<OptOutVisual />),
  quietHours: renderToStaticMarkup(<QuietHoursVisual />),
  quotes: renderToStaticMarkup(<QuotesVisual />),
};

/**
 * The opt-out words the product actually honours, read from the one file that
 * decides them rather than restated here.
 *
 * A literal used to sit in the compliance assertion below:
 * /UNSUBSCRIBE, CANCEL, END, and QUIT/. It passed for months and became a
 * ceiling the day ARRET was added to the product for French-speaking
 * customers: the page went on naming five words while the API honoured seven,
 * and this assertion was the thing holding it there. Reading the list means
 * the next keyword added to the product fails this test until the page says
 * so, which is the direction the check was always meant to point.
 */
function honouredStopKeywords(): string[] {
  const source = readFileSync(
    join(process.cwd(), "..", "api", "src", "messaging", "keywords.ts"),
    "utf8",
  );
  const block = /export const STOP_KEYWORDS = new Set\(\[([\s\S]*?)\]\)/.exec(source);
  if (!block) throw new Error("STOP_KEYWORDS is no longer a literal Set");
  return [...block[1].matchAll(/"([A-ZÀ-ſ]+)"/g)].map((m) => m[1]);
}

/** Accent-blind, because the page writes ARRET and the product also takes ARRÊT. */
function plain(text: string): string {
  return text.normalize("NFD").replaceAll(/[̀-ͯ]/g, "").toUpperCase();
}

describe("the compliance page", () => {
  it.each(["en", "fr-CA"] as const)("names every word that stops the texts, in %s", (locale) => {
    const html = renderToStaticMarkup(<CompliancePageBody locale={locale} />);
    const keywords = honouredStopKeywords();
    expect(keywords.length, "no keywords parsed, so this asserts nothing").toBeGreaterThan(4);
    for (const word of keywords) {
      expect(plain(html), `the page does not name ${word}, which the product honours`).toContain(plain(word));
    }
  });
});

describe("product embeds keep APP tokens (Law 2)", () => {
  it.each(Object.entries(EMBEDS))(
    "%s: no marketing tokens inside the product surface",
    (_value1, html) => {
      expect(html).not.toContain("--fr-olive");
      expect(html).not.toContain("--fr-ink");
      expect(html).not.toContain("--fr-frost");
      expect(html).not.toContain("--petrol"); // dead v3 alias (cobalt now)
      expect(html).not.toContain("—");
    },
  );

  it("the embeds draw with the app's own utility tokens", () => {
    expect(EMBEDS.inbox).toMatch(/bg-primary/); // the unread petrol dot
    expect(EMBEDS.inbox).toMatch(/app-tint/); // avatar + assign highlight
    expect(EMBEDS.optOut).toContain("This customer texted STOP");
    expect(EMBEDS.quietHours).toMatch(/9:14 PM/);
  });
});

describe("v4 frame chrome", () => {
  it("BrowserFrame: clean white card, NO faux-browser chrome or URL (#84), no hairline borders (Law 10)", () => {
    const html = renderToStaticMarkup(
      <BrowserFrame>
        <div>content</div>
      </BrowserFrame>,
    );
    expect(html).toContain("content");
    expect(html).toContain("--fr-card");
    // #84: the three-dot "Mac shell" + mono URL chip are gone.
    expect(html).not.toContain("loonext.com");
    expect(html).not.toContain("fr-mono-data");
    expect(html).not.toContain("--fr-frost");
    expect(html).not.toMatch(/border-b|border-\[color:var\(--hairline\)\]/);
  });

  it("PhoneFrame: Dispatch Ink bezel; the push banner mark is the double-o brand tile (#206)", () => {
    const html = renderToStaticMarkup(
      <PhoneFrame pushBanner={{ title: "Loonext", body: "New text from Karen M" }}>
        <div>screen</div>
      </PhoneFrame>,
    );
    expect(html).toContain("--fr-ink");
    expect(html).toContain("New text from Karen M");
    // The app's own icon inside the frame is the paper tile with the two
    // rings (ink + olive) — the OLD petrol loon tile is gone for good.
    expect(html).toContain("#FDFDF9"); // paper tile
    expect(html).toContain("#66801F"); // the olive second ring
    expect(html).not.toContain("#0F766E");
    expect(html).not.toContain("--fr-olive");
  });
});

describe("metadata (Law 6 + owner rule 12: canonical domain https://loonext.com)", () => {
  const METAS = {
    "shared-inbox": [sharedInboxMetadata, "/features/shared-inbox"],
    "business-number": [businessNumberMetadata, "/features/business-number"],
    compliance: [complianceMetadata, "/features/compliance"],
    "templates-and-tags": [templatesMetadata, "/features/templates-and-tags"],
    canada: [canadaMetadata, "/canada"],
  } as const;

  it.each(Object.entries(METAS))(
    "%s: canonical resolves to loonext.com, strings are dash-free",
    (_value1, [meta, path]) => {
      expect(meta.alternates?.canonical).toBe(`https://loonext.com${path}`);
      const strings = [
        requireString(meta.title ?? ""),
        (meta.description ?? ""),
      ].join(" ");
      expect(strings).not.toContain("—");
      expect(strings).not.toMatch(/\d–\d/);
      expect(strings).not.toContain("loonext.app");
    },
  );
});
