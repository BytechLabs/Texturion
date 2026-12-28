/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CompanyView } from "@/lib/api/types";
import { renderOpen } from "@/test/open-cards";
import CallingSettingsPage from "./page";
import type * as VoicemailGreetings from "@/lib/api/voicemail-greetings";

// #725: the effect note reads company and query context these tests do not mount.
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/components/settings/call-effect-note", () => ({ CallEffectNote: () => null }));


// Hoisted mock state the hooks read; tests seed it before rendering.
type QueryShape = "ready" | "pending" | "error";
const state: { company: QueryShape } = { company: "ready" };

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
const company = {
  name: "Ace Plumbing",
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
} as unknown as CompanyView;

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => queryOf(state.company, company),
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn() }),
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
    useDeleteGreeting: () => ({ isPending: false, mutate: vi.fn() }),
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

describe("/settings/missed-calls — what the page waits for", () => {
  afterEach(() => {
    state.company = "ready";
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
 * verification flow. The page is the browser-calling surface: voicemail
 * greeting, call screening, caller ID.
 */
describe("/settings/missed-calls — D43 Calling surface", () => {
  it("renders the calling cards", () => {
    const html = render();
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
    const html = renderOpen(withClient(<CallingSettingsPage />)).container.innerHTML;
    expect(html).toContain("Ring with a warning");
    expect(html).toContain("Send to voicemail");
    expect(html).toContain("flagged by mistake can still leave a message");
  });
});
