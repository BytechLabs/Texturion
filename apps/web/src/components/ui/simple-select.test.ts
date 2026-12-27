import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { sourceFiles, sourceText, stripComments } from "@/test/source-tree";

import { SimpleSelect } from "./simple-select";

/**
 * #746: one simple select.
 *
 * A short list of single choices was a native `<select>` in eight places, a
 * Radix `Select` built by hand in twenty-seven, and a button with its own
 * dropdown in two more. `SimpleSelect` is the one of them: the closed field
 * shows the chosen label only, and an option's description is drawn in the open
 * list. This scan fails on a native `<select>` or `<datalist>`, on a
 * `<SelectTrigger>` outside the two files that make it, and on a menu of radio
 * items used as a select outside the named exceptions. A name that stops
 * matching anything fails too.
 */
const NATIVE_SELECT = /<select\b|<datalist\b|\bNativeSelect\b/;
const HAND_BUILT_SELECT = /<SelectTrigger\b/;
const RADIO_MENU = /\bDropdownMenuRadioGroup\b/;

/** A menu of radio items is a record's own menu, not a form field. */
const RADIO_MENU_EXCEPTIONS: Record<string, string> = {
  "components/inbox/display-menu.tsx":
    "the inbox display menu combines a density choice and a desktop layout toggle",
  "components/for-you/arrange-page.tsx":
    "how a panel shows, in the menu that also moves it",
  "components/for-you/page-layout.tsx":
    "which phone number the page shows, inside its menu of actions",
  "components/tasks/task-fields.tsx":
    "a task's priority, opened from its own row or a small button",
  "components/shell/member-menu.tsx":
    "the account menu theme choice, inside a menu of actions",
};

const SELECT_MAKERS = new Set([
  "components/ui/select.tsx",
  "components/ui/simple-select.tsx",
]);

export function drawsNativeSelect(text: string): boolean {
  return NATIVE_SELECT.test(text);
}
export function drawsSelectByHand(text: string): boolean {
  return HAND_BUILT_SELECT.test(text);
}

const SRC = join(import.meta.dirname, "..", "..");
const files = sourceFiles(SRC, [".tsx"])
  .map((file) => ({ path: relative(SRC, file).split(sep).join("/"), file }))
  .filter(
    ({ path }) =>
      !path.endsWith('.test.tsx') &&
      !path.startsWith("components/marketing/") &&
      !path.includes("(marketing"),
  )
  .map(({ path, file }) => ({ path, text: stripComments(sourceText(file)) }));

describe("#746 one SimpleSelect", () => {
  it("recognises a native select and a hand-built Radix select", () => {
    expect(drawsNativeSelect(`<select value="a"><option /></select>`)).toBe(true);
    expect(drawsNativeSelect(`<datalist id="c" />`)).toBe(true);
    expect(drawsNativeSelect(`<NativeSelect value="a" />`)).toBe(true);
    expect(drawsSelectByHand(`<SelectTrigger id="x">`)).toBe(true);
    expect(drawsNativeSelect(`<SimpleSelect value="a" />`)).toBe(false);
    expect(drawsSelectByHand(`<SimpleSelect value="a" />`)).toBe(false);
  });

  it("no native <select> or <datalist> remains", () => {
    const offenders = files
      .filter(({ text }) => drawsNativeSelect(text))
      .map(({ path }) => path);
    expect(offenders, "use <SimpleSelect> or <SearchablePicker>").toEqual([]);
  });

  it("no file builds a select from the primitives", () => {
    const offenders = files
      .filter(({ path }) => !SELECT_MAKERS.has(path))
      .filter(({ text }) => drawsSelectByHand(text))
      .map(({ path }) => path);
    expect(
      offenders,
      "use <SimpleSelect> from components/ui/simple-select",
    ).toEqual([]);
  });

  it("a menu of radio items is not used as a select, outside the named exceptions", () => {
    const offenders = files
      .filter(({ path }) => path !== "components/ui/dropdown-menu.tsx")
      .filter(({ path }) => !(path in RADIO_MENU_EXCEPTIONS))
      .filter(({ text }) => RADIO_MENU.test(text))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
    const stale = Object.keys(RADIO_MENU_EXCEPTIONS).filter((path) => {
      const file = files.find((f) => f.path === path);
      return !file || !RADIO_MENU.test(file.text);
    });
    expect(stale).toEqual([]);
  });

  it("is used, and the scan looked", () => {
    expect(files.length).toBeGreaterThan(200);
    const users = files.filter(({ text }) => text.includes("<SimpleSelect"));
    expect(users.length).toBeGreaterThanOrEqual(15);
  });

  it("the role fields of the form, an invite and a member are the same control", () => {
    const roles = files.filter(({ text }) => text.includes("<RoleSelect")).map(({ path }) => path);
    expect(roles.toSorted()).toEqual([
      "components/settings/invite-row.tsx",
      "components/settings/invite-teammate.tsx",
      "components/settings/member-row.tsx",
    ]);
  });
});

describe("#746 the closed select shows the label only", () => {
  it("never draws an option description in the closed field", () => {
    const html = renderToStaticMarkup(
      createElement(SimpleSelect, {
        value: "member",
        onValueChange: () => {},
        options: [
          {
            value: "member",
            label: "Member",
            description: "Read and answer customers; no billing, team or settings",
          },
          {
            value: "admin",
            label: "Admin",
            description: "Everything except billing",
          },
        ],
      }),
    );
    expect(html).toContain("Member");
    expect(html).not.toContain("Read and answer customers");
    expect(html).not.toContain("Everything except billing");
  });

  it("shows the placeholder for a value that is not an option", () => {
    const html = renderToStaticMarkup(
      createElement(SimpleSelect, {
        value: "",
        onValueChange: () => {},
        placeholder: "Choose what this is",
        options: [{ value: "a", label: "A" }],
      }),
    );
    expect(html).toContain("Choose what this is");
  });
});
