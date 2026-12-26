/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freeGreetingName, GreetingRecorder } from "./greeting-recorder";
import type * as VoicemailGreetings from "@/lib/api/voicemail-greetings";

const { recordMutate, captureMutate, deleteMutate, refetchCompany, rows, toastSuccess, toastError } =
  vi.hoisted(() => ({
    recordMutate: vi.fn(),
    captureMutate: vi.fn(),
    deleteMutate: vi.fn(),
    refetchCompany: vi.fn(),
    rows: { current: [] as { id: string; name: string; duration_ms?: number }[] },
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
  }));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ refetch: refetchCompany }),
}));
vi.mock("@/lib/api/voicemail-greetings", async () => ({
  ...(await vi.importActual<typeof VoicemailGreetings>("@/lib/api/voicemail-greetings")),
  useVoicemailGreetings: () => ({ data: { data: rows.current } }),
  useRecordGreeting: () => ({ isPending: false, mutateAsync: recordMutate }),
  useDeleteGreeting: () => ({ isPending: false, mutate: deleteMutate }),
  useGreetingCaptureCall: () => ({ isPending: false, mutateAsync: captureMutate }),
}));
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

/** Records whatever it is given and stops when told to, like a browser that allowed the mic. */
class FakeRecorder {
  mimeType = "audio/webm";
  stream = { getTracks: () => [] };
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.ondataavailable?.({ data: new Blob(["voice"]) });
  }
  stop() {
    this.onstop?.();
  }
}

function setMicrophone(allowed: boolean) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () =>
        allowed ? Promise.resolve({ getTracks: () => [] }) : Promise.reject(new Error("denied")),
    },
  });
}

async function recordTake(button = "Record your own voice") {
  fireEvent.click(screen.getByRole("button", { name: button }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
  await screen.findByRole("button", { name: "Use this recording" });
}

async function openPhoneForm() {
  fireEvent.click(screen.getByRole("button", { name: "Record your own voice" }));
  fireEvent.click(await screen.findByRole("button", { name: "Record by phone" }));
}

beforeEach(() => {
  recordMutate.mockReset().mockResolvedValue({});
  captureMutate.mockReset().mockResolvedValue({});
  refetchCompany.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
  rows.current = [];
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:take");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
  setMicrophone(true);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe(GreetingRecorder, () => {
  it("offers nothing to save until there is a take to listen to", async () => {
    const { container } = render(<GreetingRecorder useFor="voicemail" />);
    expect(screen.queryByRole("button", { name: "Use this recording" })).toBeNull();
    await recordTake();
    expect(container.querySelector("audio")?.getAttribute("src")).toBe("blob:take");
  });

  it("puts a first recording to work without asking for a name", async () => {
    render(<GreetingRecorder useFor="voicemail" />);
    await recordTake();
    expect(screen.queryByLabelText("Name")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use this recording" }));

    await waitFor(() =>
      expect(recordMutate).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Voicemail greeting", useFor: "voicemail" }),
      ),
    );
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Callers now hear your recording."),
    );
  });

  it("suggests a name that is still free once there is an earlier recording", async () => {
    rows.current = [{ id: "g1", name: "Voicemail greeting" }];
    render(<GreetingRecorder useFor="voicemail" />);
    await recordTake("Record another");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Voicemail greeting 2");
  });

  it("offers no new recording once the workspace has all it can keep", () => {
    rows.current = Array.from({ length: 25 }, (_, index) => ({
      id: `g${index}`,
      name: `Greeting ${index}`,
      duration_ms: 5000,
    }));
    render(<GreetingRecorder useFor="voicemail" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/You have 25 greetings/)).not.toBeNull();

    // Any of them can go, without callers hearing it first.
    fireEvent.click(screen.getByRole("combobox", { name: "Choose one to delete" }));
    fireEvent.click(screen.getByRole("option", { name: /^Greeting 7 / }));
    expect(deleteMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleteMutate).toHaveBeenCalledWith("g7", expect.anything());
  });

  it("records an after-hours greeting for after hours only", async () => {
    render(<GreetingRecorder useFor="after_hours" />);
    await recordTake("Record an after-hours greeting");
    fireEvent.click(screen.getByRole("button", { name: "Use this recording" }));
    await waitFor(() =>
      expect(recordMutate).toHaveBeenCalledWith(
        expect.objectContaining({ name: "After-hours greeting", useFor: "after_hours" }),
      ),
    );
  });

  it("is one button, and offers the phone once it is pressed", async () => {
    render(<GreetingRecorder useFor="voicemail" />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await openPhoneForm();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use this recording" })).toBeNull();
  });

  it("says where to allow a blocked microphone", async () => {
    setMicrophone(false);
    render(<GreetingRecorder useFor="voicemail" />);
    fireEvent.click(screen.getByRole("button", { name: "Record your own voice" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/address bar/i);
    expect(screen.getByRole("button", { name: "Record by phone" })).toBeInstanceOf(Element);
  });

  it("records by phone with nothing to fill in but the number", async () => {
    const view = render(<GreetingRecorder useFor="voicemail" />);
    await openPhoneForm();
    const to = await screen.findByLabelText<HTMLInputElement>("Your number");
    expect(to.type).toBe("tel");
    expect(screen.queryByLabelText("Name")).toBeNull();
    const call = screen.getByRole<HTMLButtonElement>("button", { name: "Call me" });
    expect(call.disabled).toBe(true);

    fireEvent.change(to, { target: { value: "613 555 0199" } });
    fireEvent.click(call);
    await waitFor(() =>
      expect(captureMutate).toHaveBeenCalledWith({
        name: "Voicemail greeting",
        to: "613 555 0199",
        useFor: "voicemail",
      }),
    );
    await screen.findByText(/speak after the beep/i);
    expect(refetchCompany).not.toHaveBeenCalled();

    rows.current = [{ id: "g1", name: "Voicemail greeting" }];
    view.rerender(<GreetingRecorder useFor="voicemail" />);
    await waitFor(() => expect(refetchCompany).toHaveBeenCalled());
    expect(toastSuccess).toHaveBeenCalledWith("Callers now hear your recording.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still reports the recording when the calling window was closed", async () => {
    const view = render(<GreetingRecorder useFor="voicemail" />);
    await openPhoneForm();
    fireEvent.change(await screen.findByLabelText("Your number"), {
      target: { value: "613 555 0199" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Call me" }));
    await screen.findByText(/speak after the beep/i);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(screen.queryByRole("dialog")).toBeNull();

    rows.current = [{ id: "g1", name: "Voicemail greeting" }];
    view.rerender(<GreetingRecorder useFor="voicemail" />);
    await waitFor(() => expect(refetchCompany).toHaveBeenCalled());
  });

  it("keeps the phone form when the call could not be placed", async () => {
    captureMutate.mockRejectedValueOnce(new Error("nope"));
    render(<GreetingRecorder useFor="voicemail" />);
    await openPhoneForm();
    fireEvent.change(await screen.findByLabelText("Your number"), {
      target: { value: "+16135550199" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Call me" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByLabelText<HTMLInputElement>("Your number").value).toBe("+16135550199");
  });
});

describe(freeGreetingName, () => {
  it("numbers the name past every one already taken", () => {
    expect(freeGreetingName("Greeting", [])).toBe("Greeting");
    expect(freeGreetingName("Greeting", [{ name: "Greeting" }, { name: "Greeting 2" }])).toBe(
      "Greeting 3",
    );
  });
});
