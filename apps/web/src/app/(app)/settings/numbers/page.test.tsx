import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView, PhoneNumberSummary, PortRequest, TextEnablement } from "@/lib/api/types";
import NumbersSettingsPage from "./page";

/**
 * What the page shows, and in what order. The cards themselves are stubbed and have
 * their own suites.
 */
const state = {
  role: "owner" as "owner" | "admin" | "member",
  company: null as unknown as CompanyView,
  numbers: [] as PhoneNumberSummary[],
  portsPending: false,
  portsFailed: false,
  ports: [] as PortRequest[],
  landlines: [] as TextEnablement[],
  registrationUnfinished: false,
};

/** #523: was the held-numbers route enabled, and what did it answer. */
const held = vi.hoisted(() => ({
  asked: false,
  data: undefined as unknown,
}));

// #301: the numbers page now mounts the lead-source list. Mocked like every
// other data hook here — this file's subject is the number cards, and the
// source card has its own suite.
vi.mock("@/lib/api/lead-sources", () => ({
  useLeadSources: () => ({ data: { data: [] } }),
  useCreateLeadSource: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateLeadSource: () => ({ isPending: false, mutateAsync: vi.fn() }),
  activeSources: () => [],
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
  // #286: the page now mounts the member's own access card, which reads the
  // company id from here.
  useCompanyId: () => "c-1",
}));
// #286: the card has its own suite; this file's subject is the number list.
vi.mock("@/components/settings/my-access-card", () => ({
  MyAccessCard: () => null,
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    isPending: false,
    isError: false,
    data: state.company,
    refetch: vi.fn(),
  }),
  // #232: the widget card asks for its key only once somebody opens it, so on
  // this page it never resolves. Stubbed pending, which is the state these
  // tests actually render it in.
  useWidgetKey: () => ({ isPending: true, isError: false, data: undefined }),
  useRotateWidgetKey: () => ({ isPending: false, mutate: vi.fn() }),
  // #232 phase 3: the widget card's line picker writes through the ordinary
  // company patch. It only renders once the card is opened, which these tests
  // never do — but the module has to export it or the mock refuses to load.
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/api/numbers", () => ({
  useTakeBackNumber: () => ({ isPending: false, mutate: vi.fn() }),
  useNumbers: () => ({
    isPending: false,
    isError: false,
    data: { data: state.numbers, next_cursor: null },
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/api/porting", () => ({
  usePortRequests: () => ({
    isPending: state.portsPending,
    isError: state.portsFailed,
    data: { data: state.ports },
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/api/text-enablement", () => ({
  useTextEnablements: () => ({ isPending: false, isError: false, data: { data: state.landlines } }),
}));
vi.mock("@/lib/api/registration", () => ({
  useRegistration: () => ({ isPending: false, data: undefined }),
}));
/**
 * #523: the page asks WHY a suspended number is suspended — but only when it
 * has one and only when the reader can read the billing route at all. `asked`
 * records the enablement flag so that discipline is assertable rather than
 * assumed; the route is an authenticated billing read, and a healthy workspace
 * must never spend it.
 */
vi.mock("@/lib/api/billing", () => ({
  useHeldNumbers: (enabled: boolean) => {
    held.asked = enabled;
    return { data: held.data };
  },
}));
/** What each number's card was told. */
const numberCard = vi.hoisted(() => ({
  props: [] as { subscriptionActive?: boolean; offersOwnSettings: boolean }[],
}));
vi.mock("@/components/settings/number-row", () => ({
  needsNumberChoice: ({ status }: PhoneNumberSummary) => status === "provision_failed",
  NumberRow: (props: {
    number: PhoneNumberSummary;
    subscriptionActive?: boolean;
    offersOwnSettings: boolean;
  }) => {
    numberCard.props.push(props);
    return <div>card:{props.number.status}</div>;
  },
}));
vi.mock("@/components/settings/provision-number-dialog", () => ({
  ProvisionNumberDialog: () => null,
}));
vi.mock("@/components/settings/start-port-dialog", () => ({
  StartPortDialog: () => null,
}));
vi.mock("@/components/settings/start-text-enable-dialog", () => ({
  StartTextEnableDialog: () => null,
}));
vi.mock("@/components/settings/port-row", () => ({
  PortRow: ({ port, isNamedByBanner }: { port: PortRequest; isNamedByBanner?: boolean }) => (
    <div>{`port:${port.status}${isNamedByBanner ? ":named" : ""}`}</div>
  ),
}));
vi.mock("@/components/settings/landline-row", () => ({
  LandlineRow: ({ order, isNamedByBanner }: { order: TextEnablement; isNamedByBanner?: boolean }) => (
    <div>{`landline:${order.status}${isNamedByBanner ? ":named" : ""}`}</div>
  ),
}));
vi.mock("@/components/settings/registration-section", () => ({
  RegistrationSection: () => <div>registration</div>,
  ApprovedRegistrationRow: () => <div>approved</div>,
  isRegistrationUnfinished: () => state.registrationUnfinished,
  needsRegistration: ({ country, us_texting_enabled }: CompanyView) =>
    country !== "CA" || us_texting_enabled,
}));

function company(overrides: Partial<CompanyView> = {}): CompanyView {
  return {
    plan: "starter",
    subscription_status: "active",
    country: "US",
    ...overrides,
  } as unknown as CompanyView;
}

function activeNumber(): PhoneNumberSummary {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    status: "active",
    number_e164: "+12125550100",
    country: "US",
    requested_area_code: null,
    source: "provisioned",
    created_at: "2026-07-01T00:00:00Z",
  } as unknown as PhoneNumberSummary;
}

const render = () => renderToStaticMarkup(<NumbersSettingsPage />);

function suspendedNumber(): PhoneNumberSummary {
  return {
    id: "00000000-0000-4000-8000-000000000002",
    status: "suspended",
    number_e164: "+12125550101",
    country: "US",
    requested_area_code: null,
    source: "provisioned",
    created_at: "2026-07-01T00:00:00Z",
  } as unknown as PhoneNumberSummary;
}

beforeEach(() => {
  state.role = "owner";
  state.company = company();
  state.numbers = [];
  held.asked = false;
  held.data = undefined;
  state.portsPending = false;
  state.portsFailed = false;
  state.ports = [];
  state.landlines = [];
  state.registrationUnfinished = false;
  numberCard.props = [];
});

describe("#523 asking why a number is on hold", () => {
  it("does not ask on a workspace with nothing suspended", () => {
    // The overwhelming majority of loads. An authenticated billing read on
    // every visit to the numbers screen, to answer a question nobody asked,
    // is the cost this gate exists to avoid.
    state.numbers = [activeNumber()];
    render();
    expect(held.asked).toBe(false);
  });

  it("asks once there is a suspended number to explain", () => {
    state.numbers = [suspendedNumber()];
    render();
    expect(held.asked).toBe(true);
  });

  it("does not ask on behalf of a reader who would get a 403", () => {
    // `GET /v1/billing/held-numbers` is behind `billing.manage`. A member's
    // request could only ever fail, and the card copes with the missing answer
    // by declining to name a cause.
    state.role = "member";
    state.numbers = [suspendedNumber()];
    render();
    expect(held.asked).toBe(false);
  });

  it("tells each card whether the plan is live, so a held one can be released", () => {
    // The release rule refuses a suspended number on a dead subscription — the
    // problem there is the card, not the plan, and an irreversible control in
    // front of somebody in that state is a press made in a panic. The page is
    // the only place that fact is known.
    state.numbers = [suspendedNumber()];
    render();
    expect(numberCard.props.map((p) => p.subscriptionActive)).toEqual([true]);

    numberCard.props = [];
    state.company = company({ subscription_status: "past_due" });
    render();
    expect(numberCard.props.map((p) => p.subscriptionActive)).toEqual([false]);
  });

  it("does not ask during the grace window", () => {
    // A cancelled workspace's numbers are suspended for a different reason,
    // and the billing screen's win-back card owns that state.
    state.company = company({ subscription_status: "canceled" });
    state.numbers = [suspendedNumber()];
    render();
    expect(held.asked).toBe(false);
  });
});

describe("a number's own settings", () => {
  const offered = () => numberCard.props.map((card) => card.offersOwnSettings);

  it("are left out when they would repeat the workspace's", () => {
    state.numbers = [{ ...activeNumber(), has_own_settings: false }];
    render();
    expect(offered()).toEqual([false]);
  });

  it("are offered on a second number", () => {
    state.numbers = [
      { ...activeNumber(), has_own_settings: false },
      { ...activeNumber(), id: "n2", has_own_settings: false },
    ];
    render();
    expect(offered()).toEqual([true, true]);
  });

  it("stay reachable on an only number that has some", () => {
    state.numbers = [{ ...activeNumber(), has_own_settings: true }];
    render();
    expect(offered()).toEqual([true]);
  });
});

describe("the order of the page", () => {
  /** The words given, in the order the page has them. */
  const order = (html: string, ...words: string[]) =>
    words.toSorted((a, b) => html.indexOf(a) - html.indexOf(b));

  const transfer = (status: string, e164: string) =>
    ({ id: e164, status, phone_e164: e164, assignment_blocked: false }) as unknown as PortRequest;

  const landline = (status: string, e164: string) =>
    ({ id: e164, status, phone_e164: e164 }) as unknown as TextEnablement;

  it("puts what waits for somebody above the numbers that work", () => {
    state.numbers = [activeNumber()];
    state.ports = [transfer("in-process", "+14165550143"), transfer("exception", "+14165550144")];
    state.landlines = [landline("in-progress", "+14165550147"), landline("failed", "+14165550148")];
    const right = [
      "landline:failed",
      "port:exception",
      "card:active",
      "port:in-process",
      "landline:in-progress",
    ];
    expect(order(render(), ...right.toReversed())).toEqual(right);
  });

  it("draws the transfers and the landlines in the same list as the numbers", () => {
    state.numbers = [activeNumber()];
    state.landlines = [landline("in-progress", "+14165550147")];
    state.ports = [transfer("exception", "+14165550144")];
    const list = /<ul[^>]*>.*?<\/ul>/s.exec(render())?.[0] ?? "";
    expect(list).toContain("port:exception");
    expect(list).toContain("card:active");
    expect(list).toContain("landline:in-progress");
  });

  it("puts the transfer the banner names first, where its link leads", () => {
    state.company = company({ needs_you: { kind: "transfer_rejected", number: "+14165550146" } });
    state.ports = [transfer("exception", "+14165550144"), transfer("draft", "+14165550146")];
    const html = render();
    expect(order(html, "port:exception", "port:draft:named")).toEqual(["port:draft:named", "port:exception"]);
    expect(html.split('id="needs-you"')).toHaveLength(2);
  });

  it("says so when the transfers couldn't be loaded, and keeps the numbers", () => {
    state.numbers = [activeNumber()];
    state.portsFailed = true;
    const html = render();
    expect(html).toContain("card:active");
    expect(html).toContain("Try again");
  });

  it("puts the registration first when the banner is about that", () => {
    state.numbers = [activeNumber()];
    state.landlines = [landline("failed", "+14165550148")];
    state.registrationUnfinished = true;
    state.company = company({ needs_you: { kind: "registration_rejected", number: null } });
    const html = render();
    expect(order(html, "landline:failed", "registration")).toEqual(["registration", "landline:failed"]);
    expect(html.split("registration")).toHaveLength(2);
  });

  it("puts a number that still has to be picked above the ones that work", () => {
    state.numbers = [activeNumber(), { ...activeNumber(), id: "n2", status: "provision_failed" }];
    expect(order(render(), "card:active", "card:provision_failed")).toEqual([
      "card:provision_failed",
      "card:active",
    ]);
  });

  it("puts US registration above everything else until it is approved", () => {
    state.numbers = [activeNumber()];
    state.registrationUnfinished = true;
    const html = render();
    expect(html.indexOf("registration")).toBeGreaterThan(html.indexOf("card:"));
    expect(html.indexOf("registration")).toBeLessThan(
      html.indexOf("Add a number"),
    );
  });

  it("ends in one card of rows, with the approved registration last in it", () => {
    state.numbers = [activeNumber()];
    const html = render();
    const last = html.slice(html.lastIndexOf("<section"));
    const rows = ["Text us button for your website", "Where customers come from", "approved"];
    expect(order(last, ...rows.toReversed())).toEqual(rows);
    expect(html).not.toContain("registration");
  });

  it("offers US texting where Canada has not turned it on, and claims no approval", () => {
    state.company = company({ country: "CA", us_texting_enabled: false });
    const html = render();
    expect(html.indexOf("registration")).toBeGreaterThan(html.indexOf("Where customers come from"));
    expect(html).not.toContain("approved");
  });

  it("draws no empty card for somebody with nothing in it", () => {
    state.role = "member";
    state.company = company({ country: "CA", us_texting_enabled: false });
    expect(render()).not.toContain("<section");
  });

  it("draws nothing until every part has loaded, so nothing jumps", () => {
    state.numbers = [activeNumber()];
    state.portsPending = true;
    const html = render();
    expect(html).toContain("Loading numbers");
    expect(html).not.toContain("card:");
  });
});

it("lists a released number last, and only while it can be taken back", () => {
  const released = { ...activeNumber(), status: "released" as const };
  state.numbers = [
    { ...released, id: "kept", number_e164: "+14155550144", kept_until: "2027-01-27T12:00:00Z" },
    { ...released, id: "gone", number_e164: "+14155550145", kept_until: null },
    activeNumber(),
  ];
  const html = render();
  expect(html).toContain("Released. Take it back by Jan 27, 2027.");
  expect(html.indexOf("(415) 555-0144")).toBeGreaterThan(html.indexOf("card:active"));
  expect(html).not.toContain("(415) 555-0145");
});

describe("adding a number", () => {
  const TRANSFER = "Bring your existing number";
  const LANDLINE = "Add texting to a landline";
  const NEW = "Get a new number";
  const two = () => [activeNumber(), { ...activeNumber(), id: "n2" }];

  it("offers all three ways while the plan has a free number", () => {
    // Also the way back for a Starter who released their only number (#74).
    const html = render();
    expect(html).toContain(NEW);
    expect(html).toContain("Included in your plan.");
    expect(html).toContain(TRANSFER);
    expect(html).toContain(LANDLINE);
    expect(html).not.toContain("created automatically");
  });

  it("offers Pro its second number as included", () => {
    state.company = company({ plan: "pro" });
    state.numbers = [activeNumber()];
    expect(render()).toContain("Included in your plan.");
  });

  it("does not offer a transfer or a landline the server would refuse", () => {
    // Both need a number the plan includes, and the refusal came after the form.
    state.company = company({ us_texting_enabled: true });
    state.numbers = [activeNumber()];
    const html = render();
    expect(html).not.toContain(TRANSFER);
    expect(html).not.toContain(LANDLINE);
    expect(html).toContain("you need a free number in your plan");
    expect(html).toContain('href="/settings/billing"');
  });

  it("states what an extra number costs", () => {
    state.company = company({ us_texting_enabled: true });
    state.numbers = [activeNumber()];
    expect(render()).toContain("$5 a month.");

    state.company = company({ plan: "pro", us_texting_enabled: true });
    state.numbers = two();
    const html = render();
    expect(html).toContain("$4 a month.");
    // Pro is the largest plan, so there is nothing to look at.
    expect(html).not.toContain('href="/settings/billing"');
  });

  it("names the currency where a bare dollar sign means another one", () => {
    // #464: a Canadian workspace can buy one too, with no registration wait.
    state.company = company({ country: "CA", us_texting_enabled: false });
    state.numbers = [activeNumber()];
    expect(render()).toContain("US$5 a month.");
  });

  it("says why when no more can be added", () => {
    state.company = company({ us_texting_enabled: false });
    state.numbers = [activeNumber()];
    const waiting = render();
    expect(waiting).toContain("numbers are all in use.");
    expect(waiting).not.toContain(NEW);

    state.company = company({ us_texting_enabled: true });
    state.numbers = two();
    const full = render();
    expect(full).toContain("numbers are all in use.");
    expect(full).not.toContain(NEW);
  });

  it("says the number comes by itself before the subscription starts", () => {
    state.company = company({ subscription_status: "incomplete" });
    const html = render();
    expect(html).toContain("created automatically");
    expect(html).not.toContain("Add a number");
  });

  it("is only for people who manage numbers", () => {
    state.role = "member";
    expect(render()).not.toContain("Add a number");
  });
});
