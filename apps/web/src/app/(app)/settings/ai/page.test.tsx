/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOU_SKILLS } from "@/components/settings/lou-skills";
import { LouPage } from "@/components/shell/lou-page";
import { makeTranslate } from "@/i18n/translate";
import type { AiFeatureUsage, CompanyAiSettings } from "@/lib/api/types";
import LouSettingsPage from "./page";

const t = makeTranslate("en");

const ALL_ON: CompanyAiSettings = {
  enrich_task_address: true,
  enrich_task_due: true,
  suggest_replies: true,
  business_description: null,
  transcribe_voicemail: true,
  voicemail_intake: true,
  call_wrapup: true,
  summarize_threads: true,
};

const page = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  usage: {} as Record<string, unknown>,
  role: "owner",
  flags: {} as Record<string, boolean>,
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/lib/api/ai-settings", () => ({
  useAiSettings: () => page.settings,
  useUpdateAiSettings: () => ({
    isPending: false,
    mutate: page.mutate,
    mutateAsync: page.mutateAsync,
  }),
}));
vi.mock("@/lib/api/usage", () => ({ useUsage: () => page.usage }));
vi.mock("@/lib/api/me-company", () => ({ useMeCompany: () => ({ data: { flags: page.flags } }) }));
vi.mock("@/components/lou/lou-asking", () => ({ LouAsking: () => <textarea aria-label="asking" /> }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: page.role }) }));
vi.mock("sonner", () => ({ toast: { error: page.toastError } }));

beforeEach(() => {
  page.role = "owner";
  page.flags = {};
  page.usage = { data: undefined };
  page.mutate.mockReset();
  page.mutateAsync.mockReset().mockResolvedValue(ALL_ON);
  page.toastError.mockReset();
});
afterEach(cleanup);

function show(over: Partial<CompanyAiSettings> = {}, ...ai: AiFeatureUsage[]) {
  page.settings = { isPending: false, isError: false, data: { ...ALL_ON, ...over } };
  if (ai.length > 0) page.usage = { data: { ai } };
  render(<LouSettingsPage />);
}

function used(key: string, count: number): AiFeatureUsage {
  return { key, label: key, used: count, cap: 100, enabled: true, outcomes: [], outcomesRecorded: 0 };
}

const switchFor = (key: string) => screen.getByRole("switch", { name: t(LOU_SKILLS[key].name) });

describe("a skill's switch", () => {
  it.each([
    ["suggest_reply", { suggest_replies: false }],
    ["thread_summary", { summarize_threads: false }],
    ["enrich", { enrich_task_address: false, enrich_task_due: false }],
    ["voicemail_transcript", { transcribe_voicemail: false }],
    ["voicemail_intake", { voicemail_intake: false }],
    ["call_wrapup", { call_wrapup: false }],
  ])("%s turns off what it names and nothing else", (key, changes) => {
    show();
    fireEvent.click(switchFor(key));
    expect(page.mutate).toHaveBeenCalledOnce();
    expect(page.mutate.mock.calls[0][0]).toStrictEqual(changes);
  });

  it("turns on writing voicemails out along with what is read from it", () => {
    show({ transcribe_voicemail: false, voicemail_intake: false });
    fireEvent.click(switchFor("voicemail_intake"));
    expect(page.mutate.mock.calls[0][0]).toStrictEqual({
      voicemail_intake: true,
      transcribe_voicemail: true,
    });
  });

  it("shows off for a skill that cannot run without another", () => {
    show({ transcribe_voicemail: false, voicemail_intake: true });
    expect(switchFor("voicemail_intake").getAttribute("aria-checked")).toBe("false");
  });

  it("says so when the change was not saved", () => {
    show();
    fireEvent.click(switchFor("suggest_reply"));
    page.mutate.mock.calls[0][1].onError(new Error("offline"));
    expect(page.toastError).toHaveBeenCalledWith(t("appShell.saveThatFailed"));
  });

  it("shows a member only what is on, without a switch, and who can change it", () => {
    page.role = "member";
    show({ call_wrapup: false });
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.queryByText(t("shell.louReplyName"))).not.toBeNull();
    expect(screen.queryByText(t("shell.louWrapupName"))).toBeNull();
    expect(screen.queryByText(t("shell.louOwnersOnly"))).not.toBeNull();
  });
});

describe("a skill's monthly limit", () => {
  it("shows only when it is close or used up", () => {
    show({}, used("suggest_reply", 80), used("enrich", 100), used("call_wrapup", 12));
    expect(screen.queryByText(t("shell.louNearLimit", { used: "80", cap: "100" }))).not.toBeNull();
    expect(screen.queryByText(t("shell.louLimitReached"))).not.toBeNull();
    expect(document.body.textContent).not.toContain("12");
  });
});

describe("what the business does", () => {
  it("saves as it is typed, on its own", async () => {
    show();
    const field = screen.getByLabelText(t("shell.louBusinessLabel"));
    fireEvent.change(field, { target: { value: "We paint houses. " } });
    fireEvent.blur(field);
    await waitFor(() => expect(page.mutateAsync).toHaveBeenCalledOnce());
    expect(page.mutateAsync.mock.calls[0][0]).toStrictEqual({
      business_description: "We paint houses.",
    });
    await waitFor(() => expect(screen.queryByText(t("common.saved"))).not.toBeNull());
  });

  it("is plain text for a member, and left out when nobody wrote it", () => {
    page.role = "member";
    show({ business_description: "We paint houses." });
    expect(screen.queryByText("We paint houses.")).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    show();
    expect(screen.queryByText(t("shell.louBusinessLabel"))).toBeNull();
  });
});

describe("loading", () => {
  it("offers Try again when the settings did not load", () => {
    const refetch = vi.fn();
    page.settings = { isPending: false, isError: true, refetch };
    render(<LouSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

/*
 * D117, D212: what these words may claim. Lou writes down the crew's own voice
 * and never a call, and a catch-up never reorders or hides anything. A wrong
 * sentence here would be believed, and no other test would catch it.
 */
describe("what the page claims", () => {
  it("says whose voice is recorded, and never that a call is", () => {
    show();
    const row = document.querySelector<HTMLElement>("#ai-wrapup")!;
    expect(within(row).queryByText(/Only you are recorded\./)).not.toBeNull();
    const text = (document.body.textContent ?? "").toLowerCase();
    for (const claim of [
      "record your calls",
      "records your calls",
      "record the call",
      "records the call",
      "transcribe your calls",
      "listen to your calls",
      "listens to the call",
      "record the customer",
      "summar",
    ]) {
      expect(text, claim).not.toContain(claim);
    }
  });

  it("never offers to rank or hide", () => {
    show();
    const text = (document.body.textContent ?? "").toLowerCase();
    for (const claim of ["rank", "prioriti", "urgen", "sort your inbox", "most important", "hides"]) {
      expect(text, claim).not.toContain(claim);
    }
  });
});

describe(LouPage, () => {
  it("shows the same list as Settings, Lou", () => {
    page.settings = { isPending: false, isError: false, data: ALL_ON };
    render(<LouPage />);
    expect(screen.getAllByRole("switch")).toHaveLength(Object.keys(LOU_SKILLS).length);
    expect(screen.queryByRole("textbox", { name: "asking" })).toBeNull();
  });

  it("is the place to ask where asking is switched on for the workspace, with the list left in Settings", () => {
    page.settings = { isPending: false, isError: false, data: ALL_ON };
    page.flags = { "rollout:lou": true };
    render(<LouPage />);
    expect(screen.queryAllByRole("textbox", { name: "asking" })).toHaveLength(1);
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
  });
});
