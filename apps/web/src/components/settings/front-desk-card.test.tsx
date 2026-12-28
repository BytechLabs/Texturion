/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AskedQuestion, CompanyView } from "@/lib/api/types";
import { renderOpen } from "@/test/open-cards";
import { FrontDeskCard } from "./front-desk-card";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: save }),
}));

const ADDRESS: AskedQuestion = { kind: "address", text: "What's the address?" };
const PHOTO: AskedQuestion = { kind: "photo", text: "Could you send a photo of what needs doing?" };
const NAME: AskedQuestion = { kind: "name", text: "What's your name?" };

function open(questions = [ADDRESS, PHOTO, NAME], changes: Partial<CompanyView> = {}, canEdit = true) {
  const company = {
    front_desk_enabled: true,
    front_desk_effective_questions: questions,
    front_desk_default_texts: { address: ADDRESS.text, photo: PHOTO.text, name: NAME.text, other: "" },
    front_desk_thanks: "Thanks. Ace Plumbing will get back to you.",
    ...changes,
  } as unknown as CompanyView;
  return renderOpen(<FrontDeskCard company={company} canEdit={canEdit} />);
}

const box = (label: string) => screen.getByLabelText<HTMLTextAreaElement>(label);
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const sent = () => save.mock.calls.map(([patch]) => (patch as { front_desk_questions: AskedQuestion[] }).front_desk_questions);
/** Opens the menu the way a keyboard does. */
function add(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "Add a question" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  save.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe(FrontDeskCard, () => {
  it("shows only its switch while it is off", () => {
    open(undefined, { front_desk_enabled: false });
    expect(screen.getByRole("switch", { name: "Ask new customers a few questions" })).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows what goes out, word for word, and what comes after it", () => {
    open();
    expect(screen.getAllByRole<HTMLTextAreaElement>("textbox").map((field) => field.value)).toEqual([ADDRESS.text, PHOTO.text, NAME.text]);
    expect(screen.getByText(/“Thanks\. Ace Plumbing will get back to you\.”/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Add a question" })).toBeNull();
  });

  it("shut, shows the questions in one line", () => {
    open();
    press("Ask new customers a few questions");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(`${ADDRESS.text} ${PHOTO.text} ${NAME.text}`)).toBeDefined();
  });

  it("saves new words once, with the questions around them", async () => {
    open();
    type("Address", "Where is it");
    type("Address", "Where is it? ");
    await wait(5000);
    expect(sent()).toEqual([[{ kind: "address", text: "Where is it?" }, PHOTO, NAME]]);
  });

  it("removes one at once, and keeps the last", async () => {
    open([ADDRESS, NAME]);
    press("Remove “What's the address?”");
    await wait(0);
    expect(sent()).toEqual([[NAME]]);
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("adds one of ours in our words", async () => {
    open([ADDRESS]);
    add("Name");
    await wait(900);
    expect(sent()).toEqual([[ADDRESS, NAME]]);
  });

  it("asks one of the owner's own once it has words", async () => {
    open([ADDRESS]);
    add("Your own");
    await wait(900);
    expect(save).not.toHaveBeenCalled();
    type("Your own", "Gas or electric?");
    await wait(900);
    expect(sent()).toEqual([[ADDRESS, { kind: "other", text: "Gas or electric?" }]]);
  });

  it("goes back to our words when a question is left empty", async () => {
    open();
    type("Name", "");
    fireEvent.blur(box("Name"));
    await wait(900);
    expect(box("Name").value).toBe(NAME.text);
    expect(save).not.toHaveBeenCalled();
  });

  it("says at the field what can't be asked, and sends nothing", async () => {
    open();
    type("Photo", "Send it to www.example.com");
    await wait(900);
    expect(screen.getByRole("alert").textContent).toBe("A question can't have a link in it.");
    expect(save).not.toHaveBeenCalled();
  });

  it("says when it couldn't be saved, and keeps the words", async () => {
    save.mockRejectedValue(new Error("offline"));
    open();
    type("Address", "Where is it?");
    await wait(900);
    expect(screen.getByRole("alert").textContent).not.toBe("");
    expect(box("Address").value).toBe("Where is it?");
  });

  it("only shows them to somebody who can't change them", () => {
    open(undefined, undefined, false);
    expect(box("Address").disabled).toBe(true);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Ask new customers a few questions"]);
  });
});
