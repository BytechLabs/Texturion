/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render as mount, screen } from "@testing-library/react";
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

const state = {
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
// #740: the lists behind the tabs. Each stub names itself so a test can tell
// which list is on screen; the rows are theirs to test.
vi.mock("@/components/inbox/conversation-row", () => ({
  ConversationRow: () => <li>conversation-row</li>,
}));
vi.mock("@/components/calls/call-row", () => ({
  CallRow: () => <li>call-row</li>,
}));
vi.mock("@/lib/api/gallery", () => ({
  useAttachmentGallery: () => ({
    data: undefined,
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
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
  // #291: the address list mounts under the address field. No rows and no
  // pending writes, so it renders its "Add another address" affordance and
  // these assertions stay about the record above it.
  useAddContactAddress: () => ({
    isPending: false,
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
  }),
  useUpdateContactAddress: () => ({ isPending: false, mutate: vi.fn() }),
  useRemoveContactAddress: () => ({ isPending: false, mutate: vi.fn() }),
  // #291: the phone list mounts at the top of the record. No rows and no
  // pending writes, so it renders its "Add another number" affordance and
  // these assertions stay about the record below it.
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
// #291: the page mounts ContactCustomFields, whose hook reaches
// CompanyProvider — which this static-render harness does not set up. An empty
// definition list is the state for every workspace that has not defined any,
// and it makes the component render nothing, which is what these assertions
// about the record above it assume.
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
// Its request hook reaches the provider too. Not pending and never called — these
// assertions are about the record above it.
vi.mock("@/lib/api/exports", () => ({
  useExportContactHistory: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/api/contact-fields", () => ({
  useContactFields: () => ({ isPending: false, data: { data: [], cap: 10 } }),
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
// #690: the linked-tasks list is its own query; this harness mounts no client.
vi.mock("@/lib/api/task-links", () => ({
  useLinkedTasks: () => ({ data: undefined }),
}));
vi.mock("@/lib/api/calls", () => ({
  useCalls: () => ({
    data: undefined,
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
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

  it("switches tabs with replaceState, keeping the other params, and no router call", () => {
    window.history.replaceState(null, "", "/contacts/c-1?from=calls");
    const replace = vi.spyOn(window.history, "replaceState");
    mount(<ContactDetailPage params={resolvedParams("c-1")} />);
    const tabs = screen.getAllByRole("radiogroup", { name: "Contact sections" });
    const desktop = tabs.find((group) => group.className.includes("lg:flex"))!;
    fireEvent.click(
      Array.from(desktop.querySelectorAll('[role="radio"]')).find(
        (radio) => radio.textContent === "Calls",
      ) as HTMLElement,
    );
    expect(replace).toHaveBeenCalledWith(null, "", "/contacts/c-1?from=calls&tab=calls");
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("/contacts/[id] tags and unmerge (#695)", () => {
  it("shows the tags the customer carries, each with a way to remove it", () => {
    state.contact = contact({
      tags: [
        { id: "t-1", name: "Property manager", color: null },
        { id: "t-2", name: "Warranty", color: null },
      ],
    });
    const html = render("c-1");
    expect(html).toContain("Property manager");
    expect(html).toContain("Remove tag Warranty");
    expect(html).toContain("Add a tag");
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

describe("/contacts/[id] record attribution (#191)", () => {
  it("shows who added the contact when the name resolves", () => {
    state.contact = contact({
      created_by_name: "Sam Cortez",
      created_at: "2026-07-01T00:00:00Z",
    });
    const html = render("c-1");
    expect(html).toContain("Added by Sam Cortez on");
  });

  it("shows nothing when the actor name is null (older contact)", () => {
    state.contact = contact({ created_by_name: null, updated_by_name: null });
    const html = render("c-1");
    expect(html).not.toContain("Added by");
    expect(html).not.toContain("Edited by");
  });

  it("adds an edited line only when a different member last edited it", () => {
    state.contact = contact({
      created_by_name: "Sam Cortez",
      updated_by_name: "Dana Rivera",
    });
    const html = render("c-1");
    expect(html).toContain("Added by Sam Cortez on");
    expect(html).toContain("Edited by Dana Rivera");
  });

  it("omits the edited line when the same member added and last edited it", () => {
    state.contact = contact({
      created_by_name: "Sam Cortez",
      updated_by_name: "Sam Cortez",
    });
    const html = render("c-1");
    expect(html).toContain("Added by Sam Cortez on");
    expect(html).not.toContain("Edited by");
  });
});

describe("/contacts/[id] activity (#714)", () => {
  it("shows the one activity timeline in place of the History and Call history cards", () => {
    const html = render("c-1");
    expect(html).toContain("Activity");
    for (const filter of ["All", "Messages", "Calls", "Changes"]) expect(html).toContain(filter);
    expect(html).not.toContain("Call history");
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
      "Export their messages",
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

describe("/contacts/[id] sections (#740)", () => {
  const withThreads = () => {
    state.conversations = {
      pages: [{ data: [{ id: "conv-9", status: "open" }], next_cursor: null }],
      pageParams: [],
    };
  };
  const tabs = ["activity", "conversations", "calls", "tasks", "files"] as const;
  const marks = {
    activity: "Messages",
    conversations: "conversation-row",
    calls: "No calls yet",
    tasks: "No tasks yet",
    files: "Photos and files shared",
  };

  it("offers every section as a tab, on a phone and on a desktop", () => {
    const html = render("c-1");
    for (const label of ["Details", "Activity", "Conversations", "Calls", "Tasks", "Files"]) {
      expect(html).toContain(label);
    }
  });

  it("shows one list at a time, whichever tab the link names", () => {
    withThreads();
    for (const tab of tabs) {
      state.query = `tab=${tab}`;
      const html = render("c-1");
      expect(html, tab).toContain(marks[tab]);
      for (const other of tabs.filter((name) => name !== tab)) {
        if (other === "activity") continue;
        expect(html, `${tab} hides ${other}`).not.toContain(marks[other]);
      }
      // The timeline is the only list with its own filter row.
      if (tab === "activity") continue;
      expect(html).not.toContain("Changes");
    }
  });

  it("keeps the details column on screen beside any tab", () => {
    state.query = "tab=calls";
    expect(render("c-1")).toContain("contact-name");
  });

  it("hides empty detail fields behind Add details", () => {
    const html = render("c-1");
    expect(html).toContain("Add details");
    expect(html).toContain("contact-name");
    for (const id of ["contact-business", "contact-address", "contact-email", "contact-notes"]) {
      expect(html).not.toContain(id);
    }
  });

  it("shows the fields that are filled, and offers more numbers and addresses on request", () => {
    state.contact = contact({
      business_name: "Maple Property Group",
      address: "12 Elm St",
      email: "dana@example.com",
      notes: "Gate code 4411",
    });
    mount(<ContactDetailPage params={resolvedParams("c-1")} />);
    for (const label of ["Business", "Address", "Email", "Notes"]) {
      expect(screen.getByLabelText(label)).toBeInstanceOf(Element);
    }
    expect(screen.queryByText("Add another number")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add details" }));
    expect(screen.getByText("Add another number")).toBeInstanceOf(Element);
    expect(screen.getByText("Add another address")).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Add details" })).toBeNull();
  });

  it("keeps the header actions, tags and consent reachable on every tab", () => {
    for (const query of ["", "tab=files", "tab=calls"]) {
      state.query = query;
      const html = render("c-1");
      expect(html).toContain("Message");
      expect(html).toContain("Add a tag");
      expect(html).toContain("No consent recorded yet");
      expect(html).toContain("More actions for");
    }
  });

  it("opens the timezone picker when a link asks for it", () => {
    const picker = 'id="contact-timezone"';
    expect(render("c-1")).not.toContain(picker);
    state.query = "edit=timezone";
    expect(render("c-1")).toContain(picker);
  });

  it("identifies call consent on the contact", () => {
    state.contact = contact({ consent_source: "inbound_call" });
    expect(render()).toContain("Consent: they called you first");
  });
});
