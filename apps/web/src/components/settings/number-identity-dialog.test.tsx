/**
 * @vitest-environment happy-dom
 *
 * #307: how one number answers. What is sent is only what somebody changed: sending
 * back a value that follows the workspace would make it the number's own, and it
 * would stop following without anybody choosing that.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NumberIdentityDialog } from "./number-identity-dialog";
import { ApiError } from "@/lib/api/error";
import type { NumberIdentity } from "@/lib/api/types";

const { save, greetingRows, workspaceRecording, toastSuccess, toastError, identity } = vi.hoisted(() => {
  const defaultIdentity: Partial<NumberIdentity> = {
    label: { value: "Reed Roofing", inherited: true },
    voicemail_greeting: {
      value: "You have reached Reed Roofing.",
      inherited: true,
    },
    away_message: { value: "We are closed.", inherited: true },
    mctb_enabled: { value: true, inherited: true },
    mctb_message: { value: null, inherited: true },
    voicemail_greeting_id: { value: null, inherited: true },
    after_hours_calls: { value: "ring_everyone", inherited: true },
    after_hours_greeting_id: { value: null, inherited: true },
    ring_strategy: { value: "all", inherited: true },
    ring_seconds: { value: 45, inherited: true },
    lead_source_id: null,
  };

  return {
    save: vi.fn(),
    greetingRows: { current: [] as { id: string; name: string }[] },
    workspaceRecording: { current: null as string | null },
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    identity: { current: defaultIdentity },
  };
});

// #717: the workspace's own answers, which the inherit choices name.
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    data: {
      name: "Reed Roofing",
      locale: "en",
      voicemail_greeting: "You have reached Reed Roofing.",
      away_message: "We are closed.",
      mctb_message: null,
      mctb_enabled: true,
      after_hours_calls: "ring_everyone",
      ring_strategy: "all",
      ring_seconds: 45,
      voicemail_greeting_id: workspaceRecording.current,
    },
  }),
}));

vi.mock("@/lib/api/numbers", () => ({
  useNumberIdentity: () => ({ isPending: false, data: identity.current }),
  useSetNumberIdentity: () => ({ isPending: false, mutateAsync: save }),
}));
vi.mock("@/lib/api/voicemail-greetings", () => ({
  useVoicemailGreetings: () => ({ data: { data: greetingRows.current } }),
}));
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));


beforeEach(() => {
  save.mockReset();
  save.mockResolvedValue(identity.current);
  toastSuccess.mockReset();
  toastError.mockReset();
  greetingRows.current = [];
  workspaceRecording.current = null;
  identity.current = {
    label: { value: "Reed Roofing", inherited: true },
    voicemail_greeting: {
      value: "You have reached Reed Roofing.",
      inherited: true,
    },
    away_message: { value: "We are closed.", inherited: true },
    mctb_enabled: { value: true, inherited: true },
    mctb_message: { value: null, inherited: true },
    voicemail_greeting_id: { value: null, inherited: true },
    after_hours_calls: { value: "ring_everyone", inherited: true },
    after_hours_greeting_id: { value: null, inherited: true },
    ring_strategy: { value: "all", inherited: true },
    ring_seconds: { value: 45, inherited: true },
  };
});

afterEach(cleanup);

function open() {
  render(
    <NumberIdentityDialog numberId="n1" number="+14155560150" open onOpenChange={() => {}} />,
  );
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const press = (name: string) => fireEvent.click(row(name));
const choices = () => screen.getAllByRole("radio").map((choice) => choice.textContent);

describe("how a number answers", () => {
  it("is one shut row for each setting, and names the number", () => {
    open();
    expect(screen.getByText("(415) 556-0150")).toBeInstanceOf(Element);
    expect(screen.getAllByText("Same as your workspace")).toHaveLength(7);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("says in the row what this number has of its own", () => {
    greetingRows.current = [{ id: "g1", name: "After hours" }];
    identity.current = {
      ...identity.current,
      label: { value: "Reed Roofing Sales", inherited: false },
      ring_strategy: { value: "in_turn", inherited: false },
      after_hours_calls: { value: "voicemail", inherited: false },
      voicemail_greeting_id: { value: "g1", inherited: false },
      mctb_enabled: { value: false, inherited: false },
    };
    open();
    expect(row("Name for this number").textContent).toContain("Reed Roofing Sales");
    expect(row("How the phones ring").textContent).toContain("One at a time");
    expect(row("After-hours calls").textContent).toContain("Send to voicemail");
    expect(row("Voicemail greeting").textContent).toContain("After hours");
    expect(row("Text back a missed caller").textContent).toContain("Off");
    expect(screen.getAllByText("Same as your workspace")).toHaveLength(2);
  });

  it("opens one setting at a time", () => {
    open();
    press("How the phones ring");
    expect(choices()).toEqual(["Same as your workspace (All at once)", "One at a time"]);
    press("How long they ring");
    expect(choices()[0]).toBe("Same as your workspace (45 seconds)");
    expect(choices()).toHaveLength(4);
    press("How long they ring");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("saves a choice as it is made, and null to follow the workspace again", async () => {
    identity.current.after_hours_calls = { value: "voicemail", inherited: false };
    open();
    press("After-hours calls");
    fireEvent.click(screen.getByRole("radio", { name: /^Ring only whoever/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ after_hours_calls: "on_call_only" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Same as/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ after_hours_calls: null }));
  });

  it("still shows a choice that is the workspace's own answer", () => {
    // Hiding it would hide the state in force.
    identity.current.ring_strategy = { value: "all", inherited: false };
    open();
    press("How the phones ring");
    expect(choices()).toHaveLength(3);
  });

  it("starts the box with what a customer gets now, and sends nothing until it changes", () => {
    open();
    press("Voicemail greeting");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(
      "You have reached Reed Roofing.",
    );
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    press("Text back a missed caller");
    // Nobody wrote one, so it is the text that goes out today, with this number's name.
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toContain("Reed Roofing");
    expect(save).not.toHaveBeenCalled();
  });

  it("saves only the words that changed, and says they are live", async () => {
    open();
    press("Name for this number");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Reed Roofing Sales" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ label: "Reed Roofing Sales" }));
    await waitFor(() => expect(toastSuccess.mock.calls[0][0]).toMatch(/straight away/i));
  });

  it("keeps unsaved words while another setting is opened and changed", async () => {
    open();
    press("Name for this number");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Reed Roofing Sales" } });
    press("How the phones ring");
    fireEvent.click(screen.getByRole("radio", { name: "One at a time" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ring_strategy: "in_turn" }));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("Reed Roofing Sales");
  });

  it.each([
    ["the workspace's own words", "You have reached Reed Roofing."],
    ["an emptied box", " "],
  ])("goes back to following the workspace for %s", async (_, typed) => {
    identity.current.voicemail_greeting = { value: "Sales line.", inherited: false };
    open();
    press("Voicemail greeting");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: typed } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ voicemail_greeting: null }));
  });

  it("offers the way back for a number's own words", async () => {
    identity.current.voicemail_greeting = { value: "Sales line.", inherited: false };
    open();
    press("Voicemail greeting");
    fireEvent.click(screen.getByRole("button", { name: "Use the workspace's" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ voicemail_greeting: null }));
  });

  it("offers recordings once there are some, and hides the words while one plays", () => {
    open();
    press("Voicemail greeting");
    expect(screen.queryByRole("radio")).toBeNull();
    cleanup();

    greetingRows.current = [{ id: "g1", name: "After hours" }];
    open();
    press("Voicemail greeting");
    expect(choices()).toEqual([
      "Same as your workspace",
      "After hours",
      "This number's own words, read aloud",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();

    identity.current.voicemail_greeting_id = { value: "g1", inherited: false };
    open();
    press("Voicemail greeting");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("follows the workspace's recording unless the number has its own words", async () => {
    greetingRows.current = [{ id: "g1", name: "Reception" }];
    workspaceRecording.current = "g1";
    identity.current.voicemail_greeting_id = { value: "g1", inherited: true };
    open();
    press("Voicemail greeting");
    expect(choices()).toEqual([
      "Same as your workspace (Reception)",
      "This number's own words, read aloud",
    ]);
    cleanup();

    identity.current.voicemail_greeting = { value: "Sales line.", inherited: false };
    identity.current.voicemail_greeting_id = { value: null, inherited: true };
    open();
    press("Voicemail greeting");
    expect(screen.getByRole("radio", { checked: true }).textContent).toContain("own words");
    expect(screen.queryByRole("button", { name: "Use the workspace's" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Same as your workspace (Reception)" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ voicemail_greeting: null, voicemail_greeting_id: null }),
    );
  });

  it("saves a number's own greeting in place of the recording it played", async () => {
    greetingRows.current = [{ id: "g1", name: "Reception" }];
    identity.current.voicemail_greeting_id = { value: "g1", inherited: false };
    open();
    press("Voicemail greeting");
    fireEvent.click(screen.getByRole("radio", { name: "This number's own words, read aloud" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Sales line." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        voicemail_greeting: "Sales line.",
        voicemail_greeting_id: null,
      }),
    );
  });

  it("texts back a missed caller, or doesn't, and shows the text only when it goes out", async () => {
    open();
    press("Text back a missed caller");
    expect(choices()).toEqual(["Same as your workspace (On)", "Off"]);
    fireEvent.click(screen.getByRole("radio", { name: "Off" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ mctb_enabled: false }));
    cleanup();

    identity.current.mctb_enabled = { value: false, inherited: false };
    open();
    press("Text back a missed caller");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps the words and shows the server's reason when it refuses", async () => {
    save.mockRejectedValue(new ApiError("validation_failed", "That greeting is too long.", 422));
    open();
    press("Voicemail greeting");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError.mock.calls[0]?.[0]).toContain("too long"));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("x");
  });
});
