import { readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { AssistantPageBody } from "../assistant-page";
import { CallsPageBody } from "../calls-page";
import { ContactsPageBody } from "../contacts-page";
import { CountryProvider } from "../country";
import { SharedInbox } from "../home/inbox";
import { RemindersPageBody } from "../reminders-page";
import screens from "../screens.json";
import { SharedInboxPageBody } from "../shared-inbox-page";
import { TasksPageBody } from "../tasks-page";
import { TemplatesPageBody } from "../templates-page";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-golos-mock", className: "font-golos-mock" }),
}));

const images = join(process.cwd(), "public/site/screens");

it("ships only app images referenced in the capture manifest", () => {
  expect(readdirSync(images).toSorted()).toEqual(
    Object.keys(screens)
      .map((name) => `${name}.webp`)
      .toSorted(),
  );
});

it.each(Object.entries(screens))("%s reserves the size of its capture", async (name, file) => {
  const source = await sharp(join(images, `${name}.webp`)).metadata();
  expect(source.width).toBe(file.width);
  expect(source.height).toBe(file.height);
  const preview = await sharp(Buffer.from(file.preview, "base64")).metadata();
  expect(preview.format).toBe("webp");
  expect(preview.width).toBeLessThan(file.width);
});

describe.each(["en", "fr-CA"] as const)("the product tour in %s", (locale) => {
  const fr = locale === "fr-CA";
  const cases = [
    ["home", SharedInbox, fr ? ["inbox-desktop-fr", "inbox-phone-fr"] : ["inbox-desktop", "inbox-phone"]],
    ["inbox", SharedInboxPageBody, fr ? ["inbox-fr", "conversation-fr"] : ["inbox", "notes"]],
    ["assistant", AssistantPageBody, [fr ? "lou-fr" : "lou"]],
    ["calls", CallsPageBody, [fr ? "call-history-fr" : "call-history"]],
    ["contacts", ContactsPageBody, [fr ? "contact-fr" : "contact"]],
    ["reminders", RemindersPageBody, [fr ? "automatic-texts-fr" : "automatic-texts"]],
    ["tasks", TasksPageBody, fr ? ["create-task-fr", "planner-fr"] : ["create-task", "planner"]],
    ["replies", TemplatesPageBody, fr ? ["saved-picker-fr", "saved-replies-fr"] : ["saved-picker", "saved-replies"]],
  ] as const;
  it.each(cases)(
    "%s uses the expected app views with descriptions and a full-size link",
    (page, Page, files) => {
      const html = renderToStaticMarkup(
        <CountryProvider locale={locale}>
          <Page locale={locale} />
        </CountryProvider>,
      );
      const views = [...html.matchAll(/<img[^>]*src="\/site\/screens\/([a-z-]+)\.webp"[^>]*>/g)];
      expect(views.map(([, name]) => name)).toEqual(files);
      for (const [index, [image, name]] of views.entries()) {
        expect(html).toContain(`href="/site/screens/${name}.webp"`);
        expect(image).toMatch(/alt="[^"]+"/);
        const primary = index === 0 && !["home", "assistant", "calls", "reminders"].includes(page);
        expect(image).toContain(primary ? 'loading="eager"' : 'loading="lazy"');
      }
    },
  );
});
