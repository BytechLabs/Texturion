/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render as mount } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyView, Usage } from "@/lib/api/types";
import CallingSettingsPage from "./page";
import type * as VoicemailGreetings from "@/lib/api/voicemail-greetings";

// #725: the effect note reads company and query context these tests do not mount.
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/components/settings/call-effect-note", () => ({ CallEffectNote: () => null }));


// Hoisted mock state the hooks read; tests seed it before rendering.
type QueryShape = "ready" | "pending" | "error";
const state: {
  includedMinutes: number;
  company: QueryShape;
  usage: QueryShape;
} = { includedMinutes: 2500, company: "ready", usage: "ready" };

function queryOf<T>(shape: QueryShape, data: T) {
  return {
    isPending: shape === "pending",
    isError: shape === "error",
    data: shape === "ready" ? data : undefined,
    refetch: vi.fn(),
  };
}

// #134/D42: calling is included on every plan — enabled_modules carries no
// 'voice' anymore, and the page must render its cards regardless.
// Mutable so #192 tests can flip the text-back state per render.
const company = {
  name: "Ace Plumbing",
  mctb_enabled: false,
  mctb_message: null,
  voicemail_greeting: null,
  call_screening: "flag",
  cnam_display_name: null,
  caller_id_lookup: true,
  // #193: server-resolved effective caller ID (defaults to the company name).
  caller_id_effective: "Ace Plumbing",
  caller_id_source: "company_name",
  cnam_submitted_at: null,
  numbers: [],
  enabled_modules: [],
  // A live US workspace: the text-back reaches everyone, so the reach note
  // stays out of the way of every test that is not about it.
  country: "US",
  us_texting_enabled: true,
  registration: {
    brand: null,
    campaign: { status: "approved", deactivated_at: null },
  },
} as unknown as CompanyView;

/** The workspace's reach: which destinations its texts can arrive at. */
function setReach(
  country: "US" | "CA",
  usTextingEnabled: boolean,
  campaignApproved: boolean,
) {
  company.country = country;
  company.us_texting_enabled = usTextingEnabled;
  company.registration = {
    brand: null,
    campaign: campaignApproved
      ? { status: "approved", deactivated_at: null }
      : null,
  } as unknown as CompanyView["registration"];
}

function setTextBack(enabled: boolean, message: string | null) {
  company.mctb_enabled = enabled;
  company.mctb_message = message;
}

/** #193: seed the caller ID state the server would resolve. */
function setCallerId(
  custom: string | null,
  submittedAt: string | null = null,
) {
  company.cnam_display_name = custom;
  company.caller_id_effective = custom ?? "Ace Plumbing";
  company.caller_id_source = custom ? "custom" : "company_name";
  company.cnam_submitted_at = submittedAt;
}

const { patchCompany } = vi.hoisted(() => ({ patchCompany: vi.fn() }));

vi.mock("@/lib/api/companies", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return {
    useCompany: () => queryOf(state.company, company),
    // A real mutation: a new object on every render and every state change,
    // which is what turned the old autosave's unmount flush into a PATCH loop.
    useUpdateCompany: () =>
      useMutation({
        mutationFn: (patch: Record<string, unknown>) => patchCompany(patch),
      }),
  };
});
vi.mock("@/lib/api/usage", () => ({
  useUsage: () =>
    queryOf(state.usage, {
      voice: {
        used_minutes: 0,
        included_minutes: state.includedMinutes,
        overage_billed: true,
      },
    } as unknown as Usage),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));

// #309: the recorded-greeting card renders inside this page. Its data hooks
// are mocked like every other hook here — this file's subject is the WRITTEN
// greeting and the caller-ID flow, and the card has its own suite.
vi.mock("@/lib/api/voicemail-greetings", async () => {
  const actual = await vi.importActual<
    typeof VoicemailGreetings
  >("@/lib/api/voicemail-greetings");
  return {
    ...actual,
    useVoicemailGreetings: () => ({ data: { data: [] } }),
    useRecordGreeting: () => ({ isPending: false, mutateAsync: vi.fn() }),
    useDeleteGreeting: () => ({ isPending: false, mutateAsync: vi.fn() }),
    useGreetingCaptureCall: () => ({ isPending: false, mutateAsync: vi.fn() }),
  };
});


function withClient(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function render(): string {
  return renderToStaticMarkup(withClient(<CallingSettingsPage />));
}

/**
 * D36/D43: the fair-use line must state the honest allowance AND the 1¢/min
 * overage, with the figure derived from the plan's allowance
 * (voice.included_minutes = PLAN_VOICE_MINUTES), never a retyped literal.
 */
describe("/settings/missed-calls (Calling) fair-use honesty", () => {
  it("states the allowance and the 1¢ overage", () => {
    state.includedMinutes = 2500;
    const html = render();
    expect(html).toContain("2,500");
    expect(html).toContain("calling minutes a month");
    expect(html).toContain("1¢ each");
    expect(html).toContain("spending cap");
  });

  it("does not promise unlimited/uncapped calling", () => {
    state.includedMinutes = 2500;
    const html = render();
    expect(html).not.toContain("don't cost extra");
    expect(html).not.toContain("unlimited");
  });

  it("derives the figure from the plan allowance, not a hardcoded count", () => {
    state.includedMinutes = 555; // off-value proves the surface reads the prop
    const html = render();
    expect(html).toContain("555");
    expect(html).not.toContain("2,500 minutes");
  });
});

describe("/settings/missed-calls — what the page waits for", () => {
  afterEach(() => {
    state.company = "ready";
    state.usage = "ready";
  });

  it("shows the cards while the usage read is still in flight, without the footnote", () => {
    state.usage = "pending";
    const html = render();
    expect(html).toContain("Text back a missed call");
    expect(html).toContain("Caller ID");
    expect(html).not.toContain("Loading calling settings");
    expect(html).not.toContain("calling minutes a month");
  });

  it("shows the cards when the usage read fails, and no load error", () => {
    state.usage = "error";
    const html = render();
    expect(html).toContain("Caller ID");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("calling minutes a month");
  });

  it("holds the skeleton only while the company is loading", () => {
    state.company = "pending";
    const html = render();
    expect(html).toContain("Loading calling settings");
    expect(html).not.toContain("Caller ID");
  });

  it("offers a retry when the company read fails", () => {
    state.company = "error";
    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("Caller ID");
  });
});

/**
 * D43: cell forwarding is DELETED — no forward card, no cell card, no
 * verification flow. The page is the browser-calling surface: text-back,
 * voicemail greeting, call screening, caller ID.
 */
describe("/settings/missed-calls — D43 Calling surface", () => {
  it("renders the four calling cards", () => {
    const html = render();
    expect(html).toContain("Text back a missed call");
    expect(html).toContain("Voicemail");
    expect(html).toContain("Call screening");
    expect(html).toContain("Caller ID");
  });

  it("carries no trace of cell forwarding or the retired add-on gate", () => {
    const html = render();
    expect(html).not.toContain("Ring your cell");
    expect(html).not.toContain("Your cell for outbound calls");
    expect(html).not.toContain("forward");
    expect(html).not.toContain("add-on");
    expect(html).not.toContain('href="/settings/billing"');
  });

  it("previews the spoken default greeting from the company name", () => {
    const html = render();
    expect(html).toContain("You&#x27;ve reached Ace Plumbing");
    expect(html).toContain("after the beep");
  });

  it("offers the three screening choices with the divert-to-voicemail promise", () => {
    const html = render();
    expect(html).toContain("Label suspicious calls");
    expect(html).toContain("Send suspicious calls to voicemail");
    expect(html).toContain("misflagged can still leave a message");
  });
});

/**
 * #192 founder contract: the toggle decides IF the text-back fires; a product
 * default always exists server-side; the owner's text overrides only when
 * non-blank. No Save button anywhere on the card (autosave), and the message
 * input exists only while the toggle is on.
 */
describe("/settings/missed-calls — #192 text-back settings contract", () => {
  it("toggle OFF hides the message input, preview, and any Save button", () => {
    setTextBack(false, null);
    const html = render();
    expect(html).toContain("Text back missed calls");
    expect(html).not.toContain("Your text-back message");
    expect(html).not.toContain("What the caller gets");
    expect(html).not.toContain("Save text-back");
  });

  it("toggle ON with no custom text: the input holds the default, and the preview fills it in", () => {
    setTextBack(true, null);
    const html = render();
    expect(html).toContain("Your text-back message");
    expect(html).toMatch(/>\s*Sorry we missed your call! This is \{business_name\}/);
    expect(html).toContain("This is Ace Plumbing.");
    expect(html).toContain("Saves as you type");
  });

  it("toggle ON with custom text: input carries the owner's message and the preview merges it", () => {
    setTextBack(true, "You reached {business_name}. Text us your street address.");
    const html = render();
    expect(html).toContain("You reached Ace Plumbing. Text us your street address.");
  });

  it("has NO Save button in the enabled state either (autosave only)", () => {
    setTextBack(true, null);
    const html = render();
    expect(html).not.toContain("Save text-back");
    // The other cards keep their explicit saves — only the text-back card
    // moved to autosave.
    expect(html).toContain("Save greeting");
  });
});

describe("/settings/missed-calls — the text-back message autosave, mounted", () => {
  function messagePatches(): unknown[] {
    return patchCompany.mock.calls
      .map(([patch]) => patch as Record<string, unknown>)
      .filter((patch) => "mctb_message" in patch);
  }

  function typeMessage(text: string) {
    const view = mount(withClient(<CallingSettingsPage />));
    const field = view.container.querySelector("#mctb-message");
    if (!field) throw new Error("the text-back message field is not on screen");
    fireEvent.change(field, { target: { value: text } });
    return view;
  }

  async function wait(ms: number) {
    await act(() => vi.advanceTimersByTimeAsync(ms));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    patchCompany.mockReset();
    patchCompany.mockImplementation(async (patch: Record<string, unknown>) => patch);
    setTextBack(true, null);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    setTextBack(false, null);
  });

  it("sends one PATCH for the typed message while the page stays open", async () => {
    typeMessage("Back in five");
    await wait(800);
    await wait(5000);
    expect(messagePatches()).toEqual([{ mctb_message: "Back in five" }]);
  });

  it("starts a French workspace from the French words its callers get", () => {
    company.locale = "fr-CA";
    const view = mount(withClient(<CallingSettingsPage />));
    company.locale = "en";
    expect(view.container.querySelector("#mctb-message")?.textContent).toContain(
      "nous avons manque votre appel",
    );
  });

  it("keeps the default as the default when the box is opened, cleared and left", async () => {
    const view = typeMessage("");
    const field = view.container.querySelector<HTMLTextAreaElement>("#mctb-message");
    if (!field) throw new Error("the text-back message field is not on screen");
    fireEvent.blur(field);
    await wait(5000);
    expect(field.value).toContain("Sorry we missed your call!");
    expect(messagePatches()).toEqual([]);
  });

  it("goes back to the default when an owner clears their own words", async () => {
    setTextBack(true, "Back in five");
    typeMessage("");
    await wait(800);
    expect(messagePatches()).toEqual([{ mctb_message: null }]);
  });

  it("sends the last edit once when you leave inside the debounce window", async () => {
    const view = typeMessage("On a job, text me");
    await wait(300);
    view.unmount();
    await wait(0);
    expect(messagePatches()).toEqual([{ mctb_message: "On a job, text me" }]);
    await wait(5000);
    expect(messagePatches()).toEqual([{ mctb_message: "On a job, text me" }]);
  });
});

/**
 * #193 contract: the caller ID defaults to the company name and the card
 * shows the server-resolved EFFECTIVE value; changing it is an explicit
 * Change action (no always-editable field), and a fresh submission surfaces
 * the honest carrier-propagation note.
 */
describe("/settings/missed-calls — the text-back's reach", () => {
  afterEach(() => setReach("US", true, true));

  it("says US callers get nothing while registration is pending", () => {
    // The send gates refuse a US destination until the campaign is approved,
    // and the text-back is skipped without a trace when they do. A switch that
    // reads ON while nobody is texted back is the first week of every US
    // workspace.
    setTextBack(true, null);
    setReach("US", true, false);

    expect(render()).toContain(
      "get this text until your registration is approved",
    );
  });

  it("says nothing once the campaign is approved", () => {
    setTextBack(true, null);
    setReach("US", true, true);

    expect(render()).not.toContain("get this text until");
  });

  it("names the add-on for a workspace that never turned US texting on", () => {
    setTextBack(true, null);
    setReach("CA", false, false);

    expect(render()).toContain("on for this workspace");
  });

  it("stays quiet while the text-back itself is off", () => {
    setTextBack(false, null);
    setReach("US", true, false);

    expect(render()).not.toContain("get this text until");
  });
});

describe("/settings/missed-calls — #193 caller ID default + change flow", () => {
  it("unset: shows the effective name with the company-name attribution and a Change action", () => {
    setCallerId(null);
    const html = render();
    expect(html).toContain("Ace Plumbing");
    expect(html).toContain("Using your company name");
    expect(html).toContain("Change");
    // No always-editable input in view mode — changing is deliberate.
    expect(html).not.toContain('id="cnam-name"');
  });

  it("custom: shows the override and attributes it as custom", () => {
    setCallerId("ACE PLUMBERS");
    const html = render();
    expect(html).toContain("ACE PLUMBERS");
    expect(html).toContain("Custom display name");
    setCallerId(null);
  });

  it("a fresh submission shows the pending carrier-propagation note", () => {
    setCallerId(null, new Date(Date.now() - 60_000).toISOString());
    const html = render();
    expect(html).toContain("Update submitted");
    expect(html).toContain("1 to 3 days");
    setCallerId(null);
  });

  it("an old submission shows no pending note (propagation window passed)", () => {
    setCallerId(null, new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString());
    const html = render();
    expect(html).not.toContain("Update submitted");
    setCallerId(null);
  });
});
