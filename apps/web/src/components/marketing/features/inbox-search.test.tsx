// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";

import { sampleSearch } from "@/i18n/marketing/inbox-search";

import { InboxSearch } from "./inbox-search";

afterEach(cleanup);

it.each(["en", "fr-CA"] as const)("shows and filters the example texts in %s", (locale) => {
  const words = sampleSearch(locale);
  const example = <InboxSearch words={words} />;
  const [first, second, third] = words.messages;

  const initial = renderToStaticMarkup(example);
  expect(initial).toContain(first.name);
  expect(initial).toContain("<mark>valve</mark>");
  expect(initial).not.toContain(second.name);

  render(example);
  const input = screen.getByRole("searchbox", { name: words.label });
  fireEvent.click(screen.getByRole("button", { name: words.clear }));
  expect(document.activeElement).toBe(input);
  for (const row of words.messages) expect(screen.getByText(row.date)).toBeInstanceOf(Element);

  const search = (value: string) => fireEvent.change(input, { target: { value } });
  search(" Nguyen  ");
  expect(screen.getByText(second.date)).toBeInstanceOf(Element);
  expect(screen.queryByText(first.date)).toBeNull();
  search("DRAIN");
  expect(screen.getByText(third.date)).toBeInstanceOf(Element);
  expect(screen.queryByText(second.date)).toBeNull();
  search(locale === "fr-CA" ? "exterieure" : "outside");
  expect(screen.getByText(first.date)).toBeInstanceOf(Element);
  search("nothing in these conversations");
  expect(screen.getByText(words.none)).toBeInstanceOf(Element);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByText(words.none)).toBeNull();
  expect(screen.getByText(second.name)).toBeInstanceOf(Element);
});
