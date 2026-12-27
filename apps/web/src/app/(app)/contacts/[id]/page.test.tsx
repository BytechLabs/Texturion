/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render as mount, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ContactDetail } from "@/lib/api/types";
import ContactDetailPage from "./page";

/**
 * #73: the contact detail screen gains a "Message" action so a user can start
 * texting a known contact without retyping their number — it routes to the
 * compose flow with the recipient prefilled (/inbox/new?contact=<id>).
 */
const blockedRows = { current: [] as { id: string; phone_e164: string }[] };

const list = (rows: object[]) => ({
  data: { pages: [{ data: rows, next_cursor: null }], pageParams: [] },
  isPending: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
});

const state = {
  calls: [] as object[],
  files: [] as object[],
  tasks: [] as object[],
  fields: [] as object[],
  contact: null as unknown as ContactDetail,
  conversations: undefined as unknown,
  query: "",
  pending: false,
};

const erase = vi.fn();

const { router, activityReads } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  activityReads: [] as unknown[][],
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/contacts/c-1",
  useSearchParams: () => new URLSearchParams(state.query),
}));
// The lists behind the folded rows. Each stub names itself; the rows are theirs to test.
vi.mock("@/components/inbox/conversation-row", () => ({
  ConversationRow: () => <li>conversation-row</li>,
}));
vi.mock("@/components/calls/call-row", () => ({
  CallRow: () => <li>call-row</li>,
}));
vi.mock("@/lib/api/gallery", () => ({
  useAttachmentGallery: () => list(state.files),
}));
vi.mock("@/lib/api/contacts", () => ({
  useContact: () => ({
    isPending: state.pending,
    isError: false,
    error: null,
    data: state.pending ? undefined : state.contact,
    refetch: vi.fn(),
  }),
  useUpdateContact: () => ({ isPending: false, mutate: vi.fn() }),
  useAddContactAddress: () => ({
    isPending: false,
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
  }),
  useUpdateContactAddress: () => ({ isPending: false, mutate: vi.fn() }),
  useRemoveContactAddress: () => ({ isPending: false, mutate: vi.fn() }),
  useAddContactPhone: () => ({
    isPending: false,
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
  }),
  useRemoveContactPhone: () => ({ isPending: false, mutate: vi.fn() }),
  useMakePrimaryContactPhone: () => ({ isPending: false, mutate: vi.fn() }),
  useOptOutContact: () => ({ isPending: false, mutate: vi.fn() }),
  useRevokeOptOut: () => ({ isPending: false, mutate: vi.fn() }),
  useDeleteContact: () => ({ isPending: false, mutate: vi.fn() }),
  useCustomerErasure: () => ({ data: { state: "ready", legal_hold: false,
    counts: { conversations: 1, messages: 4, calls: 2, tasks: 3 } } }),
  useEraseCustomer: () => ({ isPending: false, mutate: erase, reset: vi.fn() }),
  // #695: tags on the customer, and the way back from a merge.
  useAddContactTag: () => ({ isPending: false, mutate: vi.fn() }),
  useRemoveContactTag: () => ({ isPending: false, mutate: vi.fn() }),
  useUnmergeContact: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({ data: { data: [] } }),
}));
vi.mock(import("@/lib/hooks/use-records-delete"), async (original) => ({
  ...await original(),
  useDeletedToast: () => vi.fn(),
}));
// An owner, so the menu offers everything it can.
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
  useActiveCompany: () => ({ role: "owner" }),
}));
// #696: the block list. A contact whose number is on it says so and offers
// the way back; every other contact offers the block.
vi.mock("@/lib/api/blocked-senders", () => ({
  useBlockedSenders: () => ({ data: { data: blockedRows.current } }),
  useBlockSender: () => ({ mutate: vi.fn(), isPending: false }),
  useUnblockSender: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/contact-fields", () => ({
  useContactFields: () => ({ isPending: false, data: { data: state.fields, cap: 10 } }),
  useSaveContactFields: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [] } }),
}));
vi.mock("@/lib/api/conversations", () => ({
  useConversations: () => ({
    data: state.conversations,
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
}));
// #133: the page mounts CallButton — stub the hook chain so the module graph
// never reaches src/env.ts (which throws without NEXT_PUBLIC_* vars).
// #134/D42: no 'voice' in enabled_modules — calling is included on every
// plan and the button no longer reads module state at all.
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    isPending: false,
    isError: false,
    data: { enabled_modules: [] },
  }),
}));
// #714: the activity timeline hook reaches CompanyProvider, which this harness
// deliberately does not mount (the page is rendered bare).
vi.mock("@/lib/api/record-activity", () => ({
  useRecordActivity: (...args: unknown[]) => {
    activityReads.push(args);
    return {
      data: undefined,
      isPending: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
}));
const tasksOf = ({ status }: { status?: string }) =>
  list(state.tasks.filter((task) => (task as { status: string }).status === status));
vi.mock("@/lib/api/tasks", () => ({
  TASK_PAGE_LIMIT: 100,
  useAllTasks: (filters: { status?: string }) => tasksOf(filters),
  useTasks: (filters: { status?: string }) => tasksOf(filters),
}));
vi.mock("@/lib/api/calls", () => ({
  useCalls: () => list(state.calls),
  useVoicemailUrl: () => ({
    data: undefined,
    isFetching: false,
    isError: false,
  }),
}));


function contact(overrides: Partial<ContactDetail> = {}): ContactDetail {
  return {
    id: "c-1",
    phone_e164: "+12125550123",
    name: "Dana Rivera",
    address: null,
    notes: null,
    opted_out: false,
    consent_source: null,
    consent_at: null,
    consent_attested_by: null,
    created_at: "2026-07-01T00:00:00Z",
    created_by_user_id: null,
    created_by_name: null,
    updated_by_user_id: null,
    updated_by_name: null,
    ...overrides,
  } as unknown as ContactDetail;
}

// A pre-resolved thenable so `use(params)` returns synchronously under
// renderToStaticMarkup (React reads status/value without suspending).
function resolvedParams(id: string): Promise<{ id: string }> {
  return {
    status: "fulfilled",
    value: { id },
      // oxlint-disable-next-line unicorn/no-thenable -- This fixture never resolves its queued request.
      then: () => {},
  } as unknown as Promise<{ id: string }>;
}

function render(id = "c-1"): string {
  return renderToStaticMarkup(<ContactDetailPage params={resolvedParams(id)} />);
}

/** Mounts the page and opens its menu; the labels of what it offers. */
function openMenu(): string[] {
  mount(<ContactDetailPage params={resolvedParams("c-1")} />);
  fireEvent.keyDown(screen.getByRole("button", { name: /^More actions for/ }), {
    key: "Enter",
  });
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

beforeEach(() => {
  state.contact = contact();
  state.conversations = undefined; // no existing conversation by default
  state.query = "";
  state.pending = false;
  state.calls = [];
  state.files = [];
  state.tasks = [];
  state.fields = [];
  blockedRows.current = [];
  activityReads.length = 0;
  router.push.mockReset();
  router.replace.mockReset();
});

afterEach(cleanup);

describe("/contacts/[id] opens in one wave", () => {
  it("replaces a merged contact link with the survivor", () => {
    state.contact = contact({ id: "c-survivor", name: "Surviving Contact" });
    window.history.replaceState(null, "", "/contacts/c-1?tab=calls#history");
    mount(<ContactDetailPage params={resolvedParams("c-1")} />);

    expect(router.replace).toHaveBeenCalledWith("/contacts/c-survivor?tab=calls#history");
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByText("Surviving Contact")).toBeNull();
  });

  it("starts the timeline's default read while the contact is still loading", () => {
    state.pending = true;
    const html = render("c-1");
    expect(html).toContain("Loading contact");
    expect(activityReads).toContainEqual(["contact", "c-1", null]);
  });

  it("opens the edit form in the URL, keeping the other params, and no router call", () => {
    window.history.replaceState(null, "", "/contacts/c-1?from=calls");
    const replace = vi.spyOn(window.history, "replaceState");
    mount(<ContactDetailPage params={resolvedParams("c-1")} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(replace).toHaveBeenCalledWith(null, "", "/contacts/c-1?from=calls&edit=details");
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("/contacts/[id] tags and unmerge (#695)", () => {
  it("shows the tags the customer carries, and changes them in the form", async () => {
    state.contact = contact({
      tags: [
        { id: "t-1", name: "Property manager", color: null },
        { id: "t-2", name: "Warranty", color: null },
      ],
    });
    const html = render("c-1");
    expect(html).toContain("Property manager");
    expect(html).not.toContain("Remove tag Warranty");
    state.query = "edit=details";
    mount(<ContactDetailPage params={resolvedParams("c-1")} />);
    const form = await screen.findByRole("dialog", { name: "Edit contact" });
    expect(within(form).getByRole("button", { name: "Remove tag Warranty" })).toBeInstanceOf(Element);
    expect(within(form).getByRole("button", { name: "Add a tag" })).toBeInstanceOf(Element);
  });

  it("says what was merged in, and offers Unmerge to someone who can merge", () => {
    state.contact = contact({
      merged_from: {
        id: "c-2",
        name: "Jane Smith",
        phone_e164: "+12125550199",
        merged_at: "2026-11-02T15:00:00Z",
      },
    });
    const html = render("c-1");
    expect(html).toContain("Merged from Jane Smith");
    expect(html).toContain("Unmerge");
  });

  it("says nothing about a merge when none happened", () => {
    expect(render("c-1")).not.toContain("Merged from");
  });
});

describe("/contacts/[id] Message action (#73)", () => {
  it("offers a Message action that prefills compose with this contact", () => {
    const html = render("c-1");
    expect(html).toContain("Message");
    expect(html).toContain('href="/inbox/new?contact=c-1"');
  });

  it("keeps the Message action available for an opted-out contact", () => {
    // The composer's own opt-out banner does the honest gating; the entry point
    // stays so the user can still open the (blocked) thread and see why.
    state.contact = contact({ opted_out: true });
    const html = render("c-1");
    expect(html).toContain('href="/inbox/new?contact=c-1"');
    expect(html).toContain("Opted out");
  });

  it("opens the existing conversation instead of composing (#82)", () => {
    state.conversations = {
      pages: [{ data: [{ id: "conv-9", contact_id: "c-1", status: "open" }], next_cursor: null }],
      pageParams: [],
    };
    const html = render("c-1");
    expect(html).toContain('href="/inbox/conv-9"');
    expect(html).toContain("Open conversation");
    expect(html).not.toContain("/inbox/new?contact=c-1");
  });
});

it("shows the affected counts and requires ERASE before submitting", async () => {
  erase.mockClear();
  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Erase all their data" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("Conversations 1, messages 4, calls 2, tasks 3");
  const confirm = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Erase all their data");
  expect(confirm?.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Type ERASE to confirm"), { target: { value: "ERASE" } });
  expect(confirm?.disabled).toBe(false);
  if (confirm) fireEvent.click(confirm);
  expect(erase).toHaveBeenCalledExactlyOnceWith("ERASE");
});

describe("/contacts/[id] menu", () => {
  it("holds the rare actions, and nothing the header already shows", () => {
    expect(openMenu()).toEqual([
      "Export texts and calls",
      "Block number",
      "Opt out this contact",
      "Delete contact",
      "Erase all their data",
    ]);
  });

  it("offers Unblock number and marks a contact whose number is blocked (#696)", () => {
    blockedRows.current = [{ id: "b-1", phone_e164: "+12125550123" }];
    expect(openMenu()).toContain("Unblock number");
    expect(screen.getByText("Blocked")).toBeInstanceOf(Element);
  });
});

const page = () => mount(<ContactDetailPage params={resolvedParams("c-1")} />);
const fold = (name: string) => screen.queryByRole("button", { name });

describe("/contacts/[id] details", () => {
  it("shows only what is filled in", () => {
    page();
    for (const label of ["Business", "Address", "Email", "Notes", "Tags"]) {
      expect(screen.queryByText(label)).toBeNull();
    }
    cleanup();
    state.contact = contact({
      business_name: "Maple Property Group",
      address: "12 Elm St",
      addresses: [
        { id: "a-1", label: "Home", address: "12 elm st ", is_primary: true, created_at: "" },
        { id: "a-2", label: "Rental", address: "88 Mill Rd", is_primary: false, created_at: "" },
      ],
      email: "dana@example.com",
      notes: "Side door sticks",
    });
    page();
    expect(screen.getByText("Maple Property Group")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "88 Mill Rd" }).getAttribute("href")).toContain("maps/search/?api=1&query=88+Mill+Rd");
    expect(screen.getByRole("link", { name: "dana@example.com" }).getAttribute("href")).toBe("mailto:dana@example.com");
    // The main address is on the list of addresses too.
    expect(screen.queryByText("Home")).toBeNull();
  });

  it("words the workspace's own fields, and leaves out what nobody has asked", () => {
    state.fields = [
      { key: "gate", label: "Gate code", kind: "text" },
      { key: "dog", label: "Dog on site", kind: "checkbox" },
      { key: "roof", label: "Flat roof", kind: "checkbox" },
    ];
    state.contact = contact({ custom_fields: { gate: "4821", dog: "yes" } });
    page();
    expect(screen.getByText("4821")).toBeInstanceOf(Element);
    expect(screen.getByText("Yes")).toBeInstanceOf(Element);
    expect(screen.queryByText("Flat roof")).toBeNull();
  });

  it("offers a text, a call and a copy on another number, and only the copy once it opted out", () => {
    const phones = [
      { id: "p-1", phone_e164: "+12125550177", label: "Office", created_at: "" },
      { id: "p-2", phone_e164: "+12125550178", label: null, created_at: "", opted_out: true },
    ];
    state.contact = contact({ phones });
    page();
    const menu = (number: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: `More actions for ${number}` }), { key: "Enter" });
      const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return items;
    };
    expect(menu("(212) 555-0177")).toEqual(["Message", "Call", "Copy number"]);
    expect(menu("(212) 555-0178")).toEqual(["Copy number"]);
    expect(screen.getByText("Opted out of texts")).toBeInstanceOf(Element);
  });

  it("says their time only when it isn't ours", () => {
    state.contact = contact({ timezone_resolved: new Intl.DateTimeFormat().resolvedOptions().timeZone });
    expect(render()).not.toContain(" there<");
    state.contact = contact({ timezone_resolved: "Pacific/Kiritimati" });
    expect(render()).toMatch(/\d (AM|PM) there</);
  });
});

describe("/contacts/[id] opted out", () => {
  it("offers the way back only when there is one here", () => {
    state.contact = contact({ opted_out: true, opt_out_source: "manual" });
    page();
    expect(screen.getByRole("button", { name: "Mark opted in again" })).toBeInstanceOf(Element);
    cleanup();
    state.contact = contact({ opted_out: true, opt_out_source: "stop_keyword" });
    page();
    expect(screen.getByText("Only they can opt back in, by texting START.")).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Mark opted in again" })).toBeNull();
  });
});

describe("/contacts/[id] tasks", () => {
  const task = (n: number, over = {}) => ({ id: `t-${n}`, title: `Task ${n}`, done: false, status: "open", due_at: null, due_on: null, ...over });
  const titles = () => screen.getAllByRole("button", { name: /^Task \d/ }).map((row) => row.textContent);

  it("has no Tasks part when there are none", () => {
    page();
    expect(screen.queryByRole("heading", { name: "Tasks" })).toBeNull();
  });

  it("shows five open ones, soonest first, and the rest and the done ones on request", () => {
    state.tasks = [
      ...Array.from({ length: 6 }, (_, n) => task(n + 1)),
      task(7, { due_at: "2099-01-05T15:00:00Z" }),
      task(8, { done: true, status: "done", done_at: "2020-01-05T18:00:00Z" }),
    ];
    page();
    expect(titles()).toHaveLength(5);
    expect(titles()[0]).toMatch(/^Task 7Due Jan 5, 2099/);
    fireEvent.click(screen.getByRole("button", { name: "Show all (7)" }));
    expect(titles()).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Show 1 done" }));
    expect(titles()).toContain("Task 8Done Jan 5, 2020");
  });

  it("says a day it's due on, a visit that's booked, and which one is late", () => {
    state.tasks = [
      task(1, { scheduled_at: "2099-01-07T15:00:00Z" }),
      task(2, { due_on: "2099-01-06" }),
      task(3, { due_on: "2020-01-06" }),
    ];
    page();
    expect(titles()).toEqual(["Task 3Was due Jan 6, 2020", "Task 2Due Jan 6, 2099", expect.stringMatching(/^Task 1Booked Jan 7, 2099, /)]);
    expect(screen.getByText("Was due Jan 6, 2020").className).toContain("text-warning");
  });
});

describe("/contacts/[id] folded rows", () => {
  it("draws no row with nothing behind it, and no Conversations for the one it already opens", () => {
    state.conversations = list([{ id: "conv-9", contact_id: "c-1" }]).data;
    page();
    for (const name of ["Photos and files", "Calls", "Conversations"]) expect(fold(name)).toBeNull();
    expect(fold("What happened")).toBeInstanceOf(Element);
  });

  it("opens a list in place, and the one a link names", () => {
    state.conversations = list([{ id: "conv-9", contact_id: "c-1" }, { id: "conv-8", contact_id: "c-1" }]).data;
    state.calls = [{ id: "call-1" }];
    page();
    expect(screen.queryByText("call-row")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Calls" }));
    expect(screen.getByText("call-row")).toBeInstanceOf(Element);
    cleanup();
    state.query = "tab=conversations";
    page();
    expect(screen.getAllByText("conversation-row")).toHaveLength(2);
    expect(screen.queryByText("call-row")).toBeNull();
  });
});

describe("/contacts/[id] edit form", () => {
  it("holds every field, filled in or not, and how they agreed to texts", async () => {
    state.contact = contact({ consent_source: "inbound_call" });
    state.query = "edit=details";
    page();
    const form = within(await screen.findByRole("dialog", { name: "Edit contact" }));
    for (const label of ["Name", "Business", "Address", "Email", "Notes", "Time zone", "Language of automatic texts"]) {
      expect(form.getByLabelText(label)).toBeInstanceOf(Element);
    }
    expect(form.getByText("Add another number")).toBeInstanceOf(Element);
    expect(form.getByText("Add another address")).toBeInstanceOf(Element);
    expect(form.getByText("Consent: they called you first")).toBeInstanceOf(Element);
  });

  it("opens at the time zone when a link asks for it", async () => {
    state.query = "edit=timezone";
    page();
    await screen.findByRole("dialog", { name: "Edit contact" });
    expect(document.activeElement).toBe(document.querySelector("#contact-timezone"));
  });
});
