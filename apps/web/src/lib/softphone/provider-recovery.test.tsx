/**
 * @vitest-environment happy-dom
 *
 * The softphone keeps this browser able to ring: it registers once the app has
 * finished loading, rebuilds after a dropped socket, follows a workspace
 * switch, never touches a live call, and never asks for a token the server
 * will refuse. A fake SDK client drives the real provider.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SoftphoneStatus } from "@/components/calls/softphone-status";
import { ApiError } from "@/lib/api/error";

import { hasLiveBrowserCall } from "./live-call";

type Handler = (payload?: unknown) => void;

interface FakeClient {
  handlers: Map<string, Handler>;
  disconnected: boolean;
}

const sdk = vi.hoisted(() => ({ clients: [] as FakeClient[] }));

vi.mock("@telnyx/webrtc", () => ({
  TelnyxRTC: class {
    handlers = new Map<string, Handler>();
    disconnected = false;
    constructor() {
      sdk.clients.push(this);
    }
    on(event: string, handler: Handler) {
      this.handlers.set(event, handler);
    }
    connect = vi.fn();
    disconnect() {
      this.disconnected = true;
    }
  },
}));

const company = vi.hoisted(() => ({
  id: "company-1",
  role: "owner",
  subscription: "active",
}));

const api = vi.hoisted(() => {
  const state = {
    mintError: null as Error | null,
    mints: [] as string[],
    /** What the server says about each session; nothing for one it can't answer for. */
    calls: {} as Record<string, string>,
  };
  return {
    state,
    // TanStack hands back the same mutateAsync every render inside a new
    // result object, so the mock does the same.
    mint: vi.fn(async () => {
      state.mints.push(company.id);
      if (state.mintError) throw state.mintError;
      return { token: "jwt" };
    }),
    authorize: vi.fn(async () => ({
      from: "+16135550100",
      to: "+16135550199",
      client_state: "",
      call_session_id: "v3:placed-1",
    })),
    resolve: vi.fn(async () => ({ call_session_id: "v3:customer" })),
    readState: vi.fn(async (_companyId: string, sessionId: string) => {
      const callState = state.calls[sessionId];
      if (!callState) throw new Error("no answer");
      return callState;
    }),
  };
});

vi.mock("@/lib/api/calls", () => ({
  useWebrtcToken: () => ({ mutateAsync: api.mint }),
  useAuthorizeBrowserCall: () => ({ mutateAsync: api.authorize }),
  useResolveLiveSession: () => ({ mutateAsync: api.resolve }),
  declineIncomingCall: vi.fn(async () => {}),
  readCallState: api.readState,
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({
    companyId: company.id,
    role: company.role,
    membership: {
      company_id: company.id,
      role: company.role,
      subscription_status: company.subscription,
    },
  }),
  useCompanyId: () => company.id,
}));

vi.mock("./beacons", () => ({ emitRingBeacon: () => Promise.resolve() }));
const realtime = vi.hoisted(() => ({ onEnded: (_companyId: string, _sessionId: string) => {} }));
vi.mock("@/lib/realtime/provider", () => ({
  useRealtimeCallEnded: (listener: typeof realtime.onEnded) => { realtime.onEnded = listener; },
}));

const translate = vi.hoisted(() => (key: string) => key);
// A language change hands the provider a new `t`.
const i18n = vi.hoisted(() => ({ t: translate }));
vi.mock("@/i18n/provider", () => ({ useT: () => i18n.t }));

const { SoftphoneProvider, useSoftphone } = await import("./provider");

interface FakeCall {
  id: string;
  state: string;
  direction: string;
  answer: () => void;
  hangup: () => void;
  hold: () => Promise<unknown>;
  unhold: () => Promise<unknown>;
  muteAudio: () => void;
  unmuteAudio: () => void;
  dtmf: () => void;
  remoteStream?: MediaStream;
  telnyxIDs: { telnyxCallControlId: string };
  options: {
    remoteCallerNumber: string;
    customHeaders: { name: string; value: string }[];
  };
}

let queryClient: QueryClient;
let phone: ReturnType<typeof useSoftphone> = null;

function Probe() {
  phone = useSoftphone();
  return null;
}

function tree() {
  return (
    <QueryClientProvider client={queryClient}>
      <SoftphoneProvider>
        <Probe />
        <SoftphoneStatus />
      </SoftphoneProvider>
    </QueryClientProvider>
  );
}

async function registered(count: number): Promise<FakeClient> {
  await vi.waitFor(() => expect(sdk.clients).toHaveLength(count));
  return sdk.clients[count - 1];
}

function emit(client: FakeClient, event: string, payload?: unknown) {
  act(() => client.handlers.get(event)!(payload));
}

function notify(client: FakeClient, call: FakeCall) {
  emit(client, "telnyx.notification", { type: "callUpdate", call });
}

/** An inbound INVITE as the SDK delivers it; `session` is X-Loonext-Session. */
function ring(client: FakeClient, id: string, session?: string): FakeCall {
  const call: FakeCall = {
    id,
    state: "ringing",
    direction: "inbound",
    answer: () => {
      call.state = "active";
    },
    hangup: () => {
      call.state = "hangup";
    },
    hold: async () => undefined,
    unhold: async () => undefined,
    muteAudio: () => {},
    unmuteAudio: () => {},
    dtmf: () => {},
    telnyxIDs: { telnyxCallControlId: `ccid-${id}` },
    options: {
      remoteCallerNumber: "+16135550100",
      customHeaders: session ? [{ name: "X-Loonext-Session", value: session }] : [],
    },
  };
  notify(client, call);
  return call;
}

async function answered(client: FakeClient, id: string, session?: string): Promise<FakeCall> {
  const call = ring(client, id, session);
  await act(() => phone!.answer(id));
  notify(client, call);
  return call;
}

function hangUp(client: FakeClient, call: FakeCall) {
  act(() => phone!.hangup(call.id));
  notify(client, call);
}

/** Whether leaving the page right now would ask the member first. */
function unloadIsGuarded(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function foreground() {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  sdk.clients.length = 0;
  api.state.mints.length = 0;
  api.state.mintError = null;
  api.state.calls = {};
  api.readState.mockClear();
  api.mint.mockReset();
  api.authorize.mockClear();
  company.id = "company-1";
  company.role = "owner";
  company.subscription = "active";
  i18n.t = translate;
  phone = null;
  queryClient = new QueryClient();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [] }) },
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("answers a ring from a modifier chord while a form field has focus", async () => {
  render(tree());
  const client = await registered(1);
  emit(client, "telnyx.ready");
  const call = ring(client, "shortcut-ring");
  const field = document.createElement("input");
  document.body.append(field);
  try {
    field.focus();
    const chord = new KeyboardEvent("keydown", {
      code: "KeyA", altKey: true, shiftKey: true, bubbles: true, cancelable: true,
    });
    await act(async () => { field.dispatchEvent(chord); });
    expect(chord.defaultPrevented).toBe(true);
    expect(call.state).toBe("active");
  } finally {
    field.remove();
  }
});

describe("softphone recovery", () => {
  it("rebuilds the phone after its socket drops, though every render hands it new hook results", async () => {
    render(tree());
    const first = await registered(1);
    emit(first, "telnyx.ready");
    emit(first, "telnyx.socket.close");

    await act(() => vi.advanceTimersByTimeAsync(4000));

    await registered(2);
    expect(first.disconnected).toBe(true);
  });

  it("never rebuilds under a live call, and rebuilds once it ends", async () => {
    render(tree());
    const first = await registered(1);
    emit(first, "telnyx.ready");
    const call = await answered(first, "sdk-1");
    emit(first, "telnyx.socket.close");

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(sdk.clients).toHaveLength(1);
    expect(first.disconnected).toBe(false);

    hangUp(first, call);
    await act(() => vi.advanceTimersByTimeAsync(4000));
    await registered(2);
  });

  it("keeps retrying after a temporary refusal, through the renders around it", async () => {
    api.state.mintError = new ApiError("service_unavailable", "paused", 503);
    const view = render(tree());
    await vi.waitFor(() => expect(phone!.error).toBe("shell.registrationFailed"));

    foreground();
    view.rerender(tree());
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(api.mint).toHaveBeenCalledTimes(2);
  });

  it("stops asking after a refusal that will not change, until the member's access does", async () => {
    api.state.mintError = new ApiError("forbidden", "no", 403);
    const view = render(tree());
    await vi.waitFor(() => expect(phone!.error).toBe("shell.registrationFailed"));
    expect(api.mint).toHaveBeenCalledOnce();

    foreground();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(api.mint).toHaveBeenCalledOnce();

    company.role = "admin";
    view.rerender(tree());
    foreground();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(api.mint).toHaveBeenCalledTimes(2);
  });
});

describe("softphone registration", () => {
  it("waits for the app's own requests to finish before registering", async () => {
    let finish: (value: string) => void = () => {};
    void queryClient
      .query({
        queryKey: ["boot"],
        queryFn: () => new Promise<string>((resolve) => { finish = resolve; }),
      })
      .catch(() => {});
    render(tree());

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.mint).not.toHaveBeenCalled();

    await act(async () => finish("done"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(api.mint).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(api.mint).toHaveBeenCalledOnce();
  });

  it("registers by five seconds even when the app never goes quiet", async () => {
    void queryClient
      .query({
        queryKey: ["endless"],
        queryFn: () => new Promise<string>(() => {}),
      })
      .catch(() => {});
    render(tree());

    await act(() => vi.advanceTimersByTimeAsync(4900));
    expect(api.mint).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(api.mint).toHaveBeenCalledOnce();
  });

  it("registers at once when opened to answer a call", () => {
    window.history.replaceState(null, "", "/calls?call=v3:ring-1");
    render(tree());
    expect(api.mint).toHaveBeenCalledOnce();
  });
});

describe("softphone entitlement", () => {
  it.each([
    { role: "read_only", subscription: "active" },
    { role: "bookkeeper", subscription: "active" },
    { role: "owner", subscription: "canceled" },
  ])("never asks for a token for a $role on a $subscription workspace", async (access) => {
    company.role = access.role;
    company.subscription = access.subscription;
    const view = render(tree());

    await act(() => vi.advanceTimersByTimeAsync(6000));
    foreground();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(api.mint).not.toHaveBeenCalled();
    expect(view.container.querySelector('[role="status"]')).toBeNull();
  });

  it("registers while a late payment is being retried, so calls still ring", async () => {
    company.subscription = "past_due";
    render(tree());
    await registered(1);
    expect(api.mint).toHaveBeenCalledOnce();
  });

  it("registers once the workspace's subscription becomes active", async () => {
    company.subscription = "canceled";
    const view = render(tree());
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(api.mint).not.toHaveBeenCalled();

    company.subscription = "active";
    view.rerender(tree());
    await registered(1);
    expect(view.container.querySelector('[role="status"]')).not.toBeNull();
  });
});

describe("softphone workspace switch", () => {
  it("re-registers for the new workspace at once when no call is up", async () => {
    const view = render(tree());
    const first = await registered(1);
    emit(first, "telnyx.ready");
    expect(phone!.ready).toBe(true);

    company.id = "company-2";
    view.rerender(tree());

    expect(phone!.ready).toBe(false);
    await registered(2);
    expect(first.disconnected).toBe(true);
    expect(api.state.mints).toEqual(["company-1", "company-2"]);
  });

  it("waits for a live call to end before re-registering for the new workspace", async () => {
    const view = render(tree());
    const first = await registered(1);
    emit(first, "telnyx.ready");
    const call = await answered(first, "sdk-1");

    company.id = "company-2";
    view.rerender(tree());
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(sdk.clients).toHaveLength(1);
    expect(first.disconnected).toBe(false);

    hangUp(first, call);
    await registered(2);
    expect(first.disconnected).toBe(true);
    expect(api.state.mints).toEqual(["company-1", "company-2"]);
  });

  it("tries the new workspace at once when the old one's registration failed", async () => {
    api.state.mintError = new ApiError("service_unavailable", "paused", 503);
    const view = render(tree());
    await vi.waitFor(() => expect(phone!.error).toBe("shell.registrationFailed"));

    api.state.mintError = null;
    company.id = "company-2";
    view.rerender(tree());

    await registered(1);
    expect(api.state.mints).toEqual(["company-1", "company-2"]);
  });

  it("keeps showing a failed registration through a language change", async () => {
    api.state.mintError = new ApiError("service_unavailable", "paused", 503);
    const view = render(tree());
    await vi.waitFor(() => expect(phone!.error).toBe("shell.registrationFailed"));

    i18n.t = (key: string) => key;
    view.rerender(tree());

    expect(phone!.error).toBe("shell.registrationFailed");
  });

  it("rebuilds a registration that was still starting for the old workspace", async () => {
    let release: () => void = () => {};
    api.mint.mockImplementationOnce(async () => {
      api.state.mints.push(company.id);
      await new Promise<void>((resolve) => { release = resolve; });
      return { token: "jwt" };
    });
    window.history.replaceState(null, "", "/calls?call=v3:ring-1");
    const view = render(tree());
    expect(api.mint).toHaveBeenCalledOnce();

    company.id = "company-2";
    view.rerender(tree());
    await act(async () => release());

    const second = await registered(2);
    expect(sdk.clients[0].disconnected).toBe(true);
    expect(second.disconnected).toBe(false);
    expect(api.state.mints).toEqual(["company-1", "company-2"]);
  });
});

describe("placing a call", () => {
  it("clears only the ended placement, cancels its timeout, and suppresses late invites", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    await act(() => phone!.placeCall({ to: "+16135550199", contactName: "Ari" }));
    const chip = phone!.activeId;
    expect(chip).toBe("placement:v3:placed-1");

    act(() => realtime.onEnded("company-2", "v3:placed-1"));
    act(() => realtime.onEnded("company-1", "v3:unrelated"));
    expect(phone!.activeId).toBe(chip);

    act(() => realtime.onEnded("company-1", "v3:placed-1"));
    expect(phone!.calls).toEqual([]);
    expect(phone!.error).toBe("activity.stepEnded");
    expect(ring(client, "late-op", "v3:placed-1").state).toBe("ringing");
    expect(ring(client, "late-op-fork", "v3:placed-1").state).toBe("ringing");
    expect(phone!.calls).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(48_000));
    expect(phone!.error).toBe("activity.stepEnded");
  });

  it("skips creating a placement if the call already ended before authorization returned", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    act(() => realtime.onEnded("company-1", "v3:placed-1"));

    await act(() => phone!.placeCall({ to: "+16135550199", contactName: "Ari" }));

    expect(phone!.calls).toEqual([]);
    expect(phone!.error).toBe("activity.stepEnded");
    expect(ring(client, "late-op", "v3:placed-1").state).toBe("ringing");
    expect(phone!.calls).toEqual([]);
  });

  it("waits for the phone to be registered before asking the server to dial", async () => {
    render(tree());
    const client = await registered(1);

    let placed: Promise<void> = Promise.resolve();
    act(() => {
      placed = phone!.placeCall({ to: "+16135550199", contactName: "Ari" });
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.authorize).not.toHaveBeenCalled();

    emit(client, "telnyx.ready");
    await act(() => placed);
    expect(api.authorize).toHaveBeenCalledOnce();
  });

  it("gives up without dialing when the phone never registers", async () => {
    render(tree());
    await registered(1);

    let outcome: Promise<unknown> = Promise.resolve();
    act(() => {
      outcome = phone!
        .placeCall({ to: "+16135550199", contactName: "Ari" })
        .catch((error: unknown) => error);
    });
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(((await outcome) as Error).message).toBe("shell.callStartFailed");
    expect(api.authorize).not.toHaveBeenCalled();
  });
});

describe("a live call", () => {
  it("guards page unload and reports itself only while it is up", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    expect(unloadIsGuarded()).toBe(false);
    expect(hasLiveBrowserCall()).toBe(false);

    const call = await answered(client, "sdk-1");
    expect(unloadIsGuarded()).toBe(true);
    expect(hasLiveBrowserCall()).toBe(true);

    hangUp(client, call);
    expect(unloadIsGuarded()).toBe(false);
    expect(hasLiveBrowserCall()).toBe(false);
  });

  it("lets go of the remote audio when the call ends", async () => {
    const view = render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = ring(client, "sdk-1");
    call.remoteStream = new MediaStream();
    await act(() => phone!.answer("sdk-1"));
    notify(client, call);
    const audio = view.container.querySelector("audio")!;
    expect(audio.srcObject).toBe(call.remoteStream);

    hangUp(client, call);
    expect(audio.srcObject).toBeNull();
  });

  it("acts on the call the line carries on with after a reconnect", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const before = await answered(client, "sdk-1", "v3:ring-1");
    const oldHangup = vi.spyOn(before, "hangup");
    const oldMute = vi.spyOn(before, "muteAudio");

    // The SDK lets go of its object and carries on in a new one with the same id.
    before.state = "recovering";
    notify(client, before);
    const after: FakeCall = {
      ...before,
      state: "recovering",
      muteAudio: vi.fn(),
      hangup: vi.fn(() => { after.state = "hangup"; }),
      remoteStream: new MediaStream(),
    };
    notify(client, after);
    after.state = "active";
    notify(client, after);
    expect(document.querySelector("audio")!.srcObject).toBe(after.remoteStream);

    act(() => phone!.toggleMute("sdk-1"));
    expect(after.muteAudio).toHaveBeenCalledOnce();
    expect(oldMute).not.toHaveBeenCalled();
    hangUp(client, after);
    expect(after.hangup).toHaveBeenCalledOnce();
    expect(oldHangup).not.toHaveBeenCalled();
    expect(phone!.activeCall).toBeNull();
  });

  it("ends when the server says it is over, though its hang-up never arrived", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = await answered(client, "sdk-1", "v3:ring-1");
    const other = ring(client, "sdk-2", "v3:ring-2");

    act(() => realtime.onEnded("company-1", "v3:ring-1"));
    expect(call.state).toBe("hangup");
    expect(other.state).toBe("ringing");
    notify(client, call);
    expect(phone!.activeCall).toBeNull();
    expect(phone!.calls.find(({ id }) => id === "sdk-2")?.phase).toBe("ringing");
  });

  it("asks about its call when the tab comes back, and keeps one the server still has", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = await answered(client, "sdk-1", "v3:ring-1");

    api.state.calls["v3:ring-1"] = "answered";
    foreground();
    await vi.waitFor(() => expect(api.readState).toHaveBeenCalledOnce());
    expect(call.state).toBe("active");

    api.state.calls["v3:ring-1"] = "ended_answered";
    foreground();
    await vi.waitFor(() => expect(call.state).toBe("hangup"));
  });

  it("still asks its own workspace after the app moved to another", async () => {
    const view = render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = await answered(client, "sdk-1", "v3:ring-1");
    company.id = "company-2";
    view.rerender(tree());

    api.state.calls["v3:ring-1"] = "ended_answered";
    foreground();
    await vi.waitFor(() => expect(call.state).toBe("hangup"));
    expect(api.readState).toHaveBeenCalledWith("company-1", "v3:ring-1");
    notify(client, call);
    await registered(2);
    expect(api.state.mints).toEqual(["company-1", "company-2"]);
  });

  it("ends for the teammate it was handed to", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = ring(client, "sdk-1", "v3:ring-1");
    const handed: FakeCall = {
      ...call,
      id: "sdk-2",
      hangup: vi.fn(),
      options: {
        ...call.options,
        customHeaders: [
          { name: "X-Loonext-Session", value: "v3:ring-2" },
          { name: "X-Loonext-Leg", value: "consult-t" },
        ],
      },
    };
    notify(client, handed);

    act(() => realtime.onEnded("company-1", "v3:ring-2"));
    expect(handed.hangup).toHaveBeenCalledOnce();
    expect(call.state).toBe("ringing");
  });

  it("keeps asking while the line is down, and a new phone registers once the call is over", async () => {
    render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const call = await answered(client, "sdk-1", "v3:ring-1");
    emit(client, "telnyx.socket.close");
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.readState).toHaveBeenCalledOnce();
    expect(call.state).toBe("active");

    api.state.calls["v3:ring-1"] = "ended_answered";
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(call.state).toBe("hangup");
    notify(client, call);
    await act(() => vi.advanceTimersByTimeAsync(4000));
    await expect(registered(2)).resolves.not.toBe(client);
  });
});

describe("a ring's notification", () => {
  function allowNotifications() {
    const shown: { title: string; options?: NotificationOptions; close: () => void }[] = [];
    vi.stubGlobal(
      "Notification",
      class {
        static permission = "granted";
        close = vi.fn();
        addEventListener = vi.fn();
        constructor(title: string, options?: NotificationOptions) {
          shown.push({ title, options, close: this.close });
        }
      },
    );
    return shown;
  }

  function serviceWorker() {
    const cards: { tag: string; data: unknown; close: () => void }[] = [];
    const registration = {
      active: {},
      showNotification: vi.fn(async (_title: string, options: NotificationOptions) => {
        const tag = options.tag!;
        const card = { tag, data: options.data, close: () => { cards.splice(cards.indexOf(card), 1); } };
        const same = cards.findIndex((shown) => shown.tag === tag);
        if (same !== -1) cards.splice(same, 1);
        cards.push(card);
      }),
      getNotifications: async ({ tag }: { tag: string }) => cards.filter((card) => card.tag === tag),
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => registration },
    });
    return { cards, registration };
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("is the one a push for the same call uses, and stays until the call is answered", async () => {
    allowNotifications();
    const { cards, registration } = serviceWorker();
    render(tree());
    const client = await registered(1);
    const call = ring(client, "sdk-1", "v3:ring-1");
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(registration.showNotification).toHaveBeenCalledWith(
      "shell.incomingCall",
      expect.objectContaining({
        tag: "loonext:call:v3:ring-1",
        body: "(613) 555-0100",
        requireInteraction: true,
      }),
    );

    await act(() => phone!.answer("sdk-1"));
    notify(client, call);
    await vi.waitFor(() => expect(cards).toHaveLength(0));
  });

  it("leaves the card that says how the call ended", async () => {
    allowNotifications();
    const { cards, registration } = serviceWorker();
    render(tree());
    const client = await registered(1);
    const call = ring(client, "sdk-1", "v3:ring-1");
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    await registration.showNotification("Answered by Sam", {
      tag: "loonext:call:v3:ring-1",
      data: { url: "/calls" },
    });

    hangUp(client, call);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(cards).toEqual([expect.objectContaining({ data: { url: "/calls" } })]);
  });

  it("comes from the page itself where no service worker runs", async () => {
    const shown = allowNotifications();
    render(tree());
    const client = await registered(1);
    const call = ring(client, "sdk-1", "v3:ring-1");
    await vi.waitFor(() => expect(shown).toHaveLength(1));
    expect(shown[0].options?.tag).toBe("loonext:call:v3:ring-1");

    hangUp(client, call);
    expect(shown[0].close).toHaveBeenCalledOnce();
  });
});

describe("the softphone context", () => {
  it("hands consumers the same value across a render that changed nothing", async () => {
    const view = render(tree());
    const client = await registered(1);
    emit(client, "telnyx.ready");
    const before = phone;

    view.rerender(tree());
    expect(phone).toBe(before);
  });
});
