/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { inboxExample } from "@/i18n/marketing/inbox-example";
import { LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { InboxExample } from "./inbox-example";

vi.mock("next/link", () => ({ default: "a" }));
afterEach(cleanup);

describe.each(["en", "fr-CA"] as const)("inbox handoff in %s", (locale) => {
  const words = inboxExample[locale];
  const href = localizedPath(LIVE_ROUTES.featuresAssistant, locale);
  function inbox() {
    return (
      <InboxExample words={words} louHref={href}>
        <span role="img" aria-label={words.desktop} />
      </InboxExample>
    );
  }

  it("shows the real app first and lets the reader come back from the example", () => {
    const ui = render(inbox());
    const area = ui.container.querySelector<HTMLElement>("[data-example]")!;
    expect(area.dataset.screens).toBe("");
    expect(ui.getByRole("img", { name: words.desktop })).toBeDefined();
    const toggle = ui.getByRole("button", { name: words.tryInbox });
    expect(toggle.getAttribute("aria-controls")).toBe(area.id);
    fireEvent.click(toggle);
    expect(area.dataset.screens).toBeUndefined();
    fireEvent.click(ui.getByRole("button", { name: words.showApp }));
    expect(area.dataset.screens).toBe("");
  });

  it("syncs the replies, keeps notes internal and opens the selected customer's summary", () => {
    const ui = render(inbox());
    fireEvent.click(ui.getByRole("button", { name: words.tryInbox }));
    const customer = within(ui.getByRole("group", { name: words.customer }));
    for (const thread of words.threads) {
      const contact = ui.getByRole("button", { name: new RegExp(thread.from) });
      fireEvent.click(contact);
      expect(contact.getAttribute("aria-pressed")).toBe("true");
      expect(ui.getAllByText(thread.message)).toHaveLength(2);
      expect(ui.getAllByText(thread.reply)).toHaveLength(2);
      expect(ui.getAllByText(thread.handoff)).toHaveLength(3);
      expect(ui.getByText(thread.note)).toBeDefined();
      expect(customer.queryByText(thread.note)).toBeNull();
      fireEvent.click(ui.getByRole("button", { name: words.read }));
      expect(ui.getByText(thread.recap)).toBeDefined();
      expect(customer.getByText(thread.message)).toBeDefined();
      expect(ui.getByRole("link", { name: words.lou }).getAttribute("href")).toBe(href);
    }
    fireEvent.click(ui.getByRole("button", { name: words.back }));
    expect(ui.queryByText(words.summary)).toBeNull();
    expect(ui.getByText(words.note)).toBeDefined();
  });

  it("returns to the caller when answering again and leaves modified clicks alone", () => {
    const ui = render(
      <>
        <a href="#inbox" data-handoff="" onClick={(event) => event.preventDefault()}>
          Answer
        </a>
        <section id="inbox">{inbox()}</section>
      </>,
    );
    const answer = ui.getByRole("link", { name: "Answer" });
    const example = ui.container.querySelector<HTMLElement>("[data-example]");
    expect(example?.dataset.screens).toBe("");
    fireEvent.click(ui.getByRole("button", { name: words.tryInbox }));
    const other = ui.getByRole("button", { name: new RegExp(words.threads[1].from) });
    fireEvent.click(other);
    fireEvent.click(ui.getByRole("button", { name: words.read }));
    fireEvent.click(ui.getByRole("button", { name: words.customer }));
    fireEvent.click(answer, { ctrlKey: true });
    expect(other.getAttribute("aria-pressed")).toBe("true");
    expect(example?.dataset.customer).toBe("true");
    expect(ui.getByText(words.threads[1].recap)).toBeDefined();
    fireEvent.click(ui.getByRole("button", { name: words.showApp }));
    fireEvent.click(answer);
    expect(example?.dataset.screens).toBeUndefined();
    expect(other.getAttribute("aria-pressed")).toBe("false");
    expect(example?.dataset.customer).toBe("false");
    expect(ui.queryByText(words.threads[1].recap)).toBeNull();
    expect(ui.getAllByText(words.threads[0].message)).toHaveLength(2);
  });

  it("retains the selected conversation between team and customer views", () => {
    const ui = render(inbox());
    fireEvent.click(ui.getByRole("button", { name: words.tryInbox }));
    const example = ui.container.querySelector<HTMLElement>("[data-example]");
    fireEvent.click(ui.getByRole("button", { name: new RegExp(words.threads[1].from) }));
    for (const customer of [true, false]) {
      const toggle = ui.getByRole("button", { name: customer ? words.customer : words.team });
      fireEvent.click(toggle);
      expect(example?.dataset.customer).toBe(String(customer));
      expect(toggle.getAttribute("aria-pressed")).toBe("true");
      expect(ui.getAllByText(words.threads[1].message)).toHaveLength(2);
    }
  });
});
