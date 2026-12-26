/**
 * @vitest-environment happy-dom
 *
 * The contacts table keeps its view in the URL so Back restores it, types
 * without re-rendering a row, re-renders only the row whose box was ticked,
 * and starts a contact's read before its page does.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { PageHeader } from "@/components/ui/page-header";
import type { ContactListItem } from "@/lib/api/types";
import { ContactsTable } from "./contacts-table";
import type { ContactSelection } from "./contacts-table";

const listData = vi.hoisted<{ current: unknown }>(() => ({ current: undefined }));
const { router, contactsCalls, actionsRendered } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  contactsCalls: [] as { q: string; options: unknown }[],
  actionsRendered: new Map<string, number>(),
}));

/** Next follows history writes; this stands in for its patched replaceState. */
const URL_CHANGED = "test:url";
function subscribe(onChange: () => void) {
  window.addEventListener(URL_CHANGED, onChange);
  return () => window.removeEventListener(URL_CHANGED, onChange);
}

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => {
    const search = useSyncExternalStore(subscribe, () => window.location.search);
    return useMemo(() => new URLSearchParams(search), [search]);
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a
      href={href}
      {...props}
      onClick={(event) => event.preventDefault()}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ role: "owner" }),
}));
vi.mock("@/lib/api/contacts", () => ({
  useContacts: (q: string, options: unknown) => {
    contactsCalls.push({ q, options });
    return {
      data: listData.current,
      isPending: false,
      isSuccess: true,
      isPlaceholderData: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
  contactDetailOptions: (companyId: string, id: string) => ({
    queryKey: [companyId, "contacts", "detail", id],
    queryFn: () => new Promise(() => {}),
  }),
}));
vi.mock("@/components/contacts/contact-record-actions", () => ({
  useContactActions: ({ contact: actionContact }: { contact: { id: string } }) => {
    actionsRendered.set(actionContact.id, (actionsRendered.get(actionContact.id) ?? 0) + 1);
    return { actions: [], dialogs: null };
  },
}));
vi.mock("@/components/contacts/contacts-bulk-bar", () => ({
  ContactsBulkBar: ({ selected }: { selected: unknown[] }) => <p>{selected.length} selected</p>,
}));
vi.mock("@/components/contacts/contact-filter", () => ({
  ContactListFilter: ({
    onTag,
    onField,
  }: {
    onTag: (tag: string | undefined) => void;
    onField: (field: { key: string; value: string } | undefined) => void;
  }) => (
    <>
      <button type="button" onClick={() => onTag("t-9")}>Pick tag</button>
      <button type="button" onClick={() => onField({ key: "has_dog", value: "" })}>
        Pick field
      </button>
    </>
  ),
  ContactActiveFilters: () => null,
}));


function contact(id: string, name: string): ContactListItem {
  return {
    id,
    name,
    phone_e164: "+16135550100",
    opted_out: false,
    tags: [],
    last_activity_at: null,
  } as unknown as ContactListItem;
}

let client: QueryClient;
let prefetch: MockInstance<QueryClient["query"]>;

/** The page around the list: it holds what is picked, and its header steps aside. */
function Page() {
  const [selection, setSelection] = useState<ContactSelection>(null);
  const [canPick, setCanPick] = useState(false);
  const [picking, setPicking] = useState(false);
  return (
    <QueryClientProvider client={client}>
      <PageHeader
        title="Contacts"
        picking={picking}
        secondary={
          <button type="button" disabled={!canPick} onClick={() => setSelection(new Set())}>
            Select
          </button>
        }
        primary={<button type="button">New contact</button>}
      />
      <ContactsTable
        selection={selection}
        onSelectionChange={setSelection}
        onCanPickChange={setCanPick}
        onPickingChange={setPicking}
        duplicates={<p>Dana is here twice</p>}
        emptyAction={<button type="button">Import contacts</button>}
      />
    </QueryClientProvider>
  );
}

const mount = () => render(<Page />);

/** The list with nobody on it. */
function empty() {
  listData.current = { pages: [{ data: [], next_cursor: null }], pageParams: [undefined] };
}

beforeEach(() => {
  router.push.mockReset();
  contactsCalls.length = 0;
  actionsRendered.clear();
  listData.current = {
    pages: [{ data: [contact("ct-1", "Dana"), contact("ct-2", "Sam")], next_cursor: null }],
    pageParams: [undefined],
  };
  client = new QueryClient();
  prefetch = vi.spyOn(client, "query");
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
    replace(data, unused, url);
    window.dispatchEvent(new Event(URL_CHANGED));
  });
  window.history.pushState(null, "", "/contacts");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the view lives in the URL", () => {
  it("CL-1: restores search, tag, field and sort from the URL", () => {
    window.history.pushState(null, "", "/contacts?q=smith&tag=t-1&field=system_type&value=Combi&sort=recent");
    mount();
    expect(contactsCalls.at(-1)).toEqual({
      q: "smith",
      options: { field: { key: "system_type", value: "Combi" }, tagId: "t-1", sort: "recent" },
    });
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "smith");
  });

  it("CL-2: writes the settled search with replaceState and keeps the dialer's param", () => {
    vi.useFakeTimers();
    window.history.pushState(null, "", "/contacts?new=6135550101");
    mount();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dana " } });
    void act(() => vi.advanceTimersByTime(250));
    expect(window.location.search).toBe("?new=6135550101&q=dana");
    expect(contactsCalls.at(-1)?.q).toBe("dana");
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("CL-3: writes the tag and the field answer, an empty answer included", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Pick tag" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick field" }));
    expect(window.location.search).toBe("?tag=t-9&field=has_dog&value=");
    expect(contactsCalls.at(-1)?.options).toEqual({
      field: { key: "has_dog", value: "" },
      tagId: "t-9",
      sort: "name",
    });
  });

  it("CL-11: keeps the typed text, trailing space included, when its own write comes back", () => {
    vi.useFakeTimers();
    mount();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dana " } });
    void act(() => vi.advanceTimersByTime(250));
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "dana ");
  });

  it("CL-12: empties the box when a link opens plain /contacts on the same page", () => {
    window.history.pushState(null, "", "/contacts?q=smith");
    mount();
    act(() => {
      window.history.pushState(null, "", "/contacts");
      window.dispatchEvent(new Event(URL_CHANGED));
    });
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
    expect(contactsCalls.at(-1)?.q).toBe("");
  });
});

describe("rows re-render only when they change", () => {
  it("CL-4: typing re-renders no row", () => {
    vi.useFakeTimers();
    mount();
    const before = new Map(actionsRendered);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "d" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "da" } });
    expect(actionsRendered).toEqual(before);
  });

  it("CL-5: ticking a box re-renders that row alone", () => {
    mount();
    const before = new Map(actionsRendered);
    fireEvent.click(screen.getByRole("checkbox", { name: /Dana/ }));
    expect(screen.getByText("1 selected")).toBeInstanceOf(Element);
    expect(actionsRendered.get("ct-1")).toBe((before.get("ct-1") ?? 0) + 1);
    expect(actionsRendered.get("ct-2")).toBe(before.get("ct-2"));
  });
});

describe("a row starts its contact's read", () => {
  const detailKey = (id: string) => ["c-1", "contacts", "detail", id];
  const prefetched = () =>
    prefetch.mock.calls.map(([options]) => options.queryKey);

  function row(name: string): HTMLElement {
    return screen.getByText(name).closest("tr") as HTMLElement;
  }

  it("CL-6: after 100 ms of mouse hover, not on a pass", () => {
    vi.useFakeTimers();
    mount();
    fireEvent.pointerEnter(row("Sam"), { pointerType: "mouse" });
    fireEvent.pointerLeave(row("Sam"), { pointerType: "mouse" });
    void act(() => vi.advanceTimersByTime(200));
    expect(prefetch).not.toHaveBeenCalled();
    fireEvent.pointerEnter(row("Dana"), { pointerType: "mouse" });
    void act(() => vi.advanceTimersByTime(100));
    expect(prefetched()).toEqual([detailKey("ct-1")]);
  });

  it("CL-7: on focus and on touch", () => {
    mount();
    fireEvent.focus(screen.getByRole("link", { name: "Dana" }));
    fireEvent.touchStart(row("Sam"));
    expect(prefetched()).toEqual([detailKey("ct-1"), detailKey("ct-2")]);
  });

  it("CL-8: on click, before the navigation", () => {
    const order: string[] = [];
    prefetch.mockImplementation(async () => {
      order.push("prefetch");
    });
    router.push.mockImplementation(() => {
      order.push("push");
    });
    mount();
    fireEvent.click(row("Dana").querySelectorAll("td")[2]);
    expect(order).toEqual(["prefetch", "push"]);
    expect(router.push).toHaveBeenCalledWith("/contacts/ct-1");
  });

  it("CL-9: a click on the name link prefetches and leaves the navigation to the link", () => {
    mount();
    fireEvent.click(screen.getByRole("link", { name: "Dana" }));
    expect(prefetched()).toEqual([detailKey("ct-1")]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("CL-10: a click on the checkbox does neither", () => {
    mount();
    fireEvent.click(screen.getByRole("checkbox", { name: /Dana/ }));
    expect(prefetch).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("picking contacts", () => {
  it("CL-13: the header's buttons step aside, in their place, until the last row is let go", () => {
    mount();
    const main = screen.getByRole("button", { name: "New contact" });
    fireEvent.click(screen.getByRole("checkbox", { name: /Dana/ }));
    expect(screen.getByText("1 selected")).toBeDefined();
    expect(screen.queryByRole("button", { name: "New contact" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    expect(main.isConnected).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Dana/ }));
    expect(screen.getByRole("button", { name: "New contact" })).toBe(main);
  });

  it("CL-14: a press on a row picks it instead of opening it, on its name and number too", () => {
    mount();
    const box = (name: RegExp) => screen.getByRole("checkbox", { name });
    fireEvent.click(box(/Dana/));
    const sam = screen.getByText("Sam").closest("tr") as HTMLElement;
    fireEvent.click(sam.querySelectorAll("td")[3]);
    expect(box(/Sam/).getAttribute("aria-checked")).toBe("true");
    const number = sam.querySelector("td button:not([role=checkbox])")!;
    fireEvent.click(number);
    expect(box(/Sam/).getAttribute("aria-checked")).toBe("false");
    expect(fireEvent.click(screen.getByRole("link", { name: "Sam" }))).toBe(false);
    expect(screen.getByText("2 selected")).toBeDefined();
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.click(box(/Sam/));
    fireEvent.click(box(/Dana/));
    fireEvent.click(sam.querySelectorAll("td")[3]);
    expect(router.push).toHaveBeenCalledWith("/contacts/ct-2");
  });

  it("CL-15: Select starts with nobody picked, and Select all takes everybody", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByText("0 selected")).toBeDefined();
    expect(screen.queryByText("Dana is here twice")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all 2" }));
    expect(screen.getByText("2 selected")).toBeDefined();
  });

  it("CL-16: there is nothing to select on an empty list", () => {
    empty();
    mount();
    expect(screen.getByRole("button", { name: "Select" })).toHaveProperty("disabled", true);
  });
});

describe("what a row says", () => {
  function show(over: Partial<ContactListItem>) {
    listData.current = {
      pages: [{ data: [{ ...contact("ct-1", "Dana"), ...over }], next_cursor: null }],
      pageParams: [undefined],
    };
    mount();
  }

  it("CL-17: at most two tags, then how many more", () => {
    show({ tags: ["VIP", "Warranty", "Late payer"].map((name) => ({ id: name, name })) } as never);
    expect(screen.getByText("VIP")).toBeDefined();
    expect(screen.getByText("Warranty")).toBeDefined();
    expect(screen.queryByText("Late payer")).toBeNull();
    expect(screen.getByText("+1")).toBeDefined();
  });

  it("CL-18: says who opted out, in words", () => {
    show({ opted_out: true });
    expect(screen.getByText("Opted out")).toBeDefined();
  });

  it("CL-19: somebody with no name is their number, once", () => {
    show({ name: null });
    expect(screen.getAllByText("(613) 555-0100")).toHaveLength(1);
  });
});

describe("the whole list, and less of it", () => {
  it("CL-20: two contacts that look like one are above the whole list only", () => {
    mount();
    expect(screen.getByText("Dana is here twice")).toBeDefined();
    cleanup();
    window.history.pushState(null, "", "/contacts?q=smith");
    mount();
    expect(screen.queryByText("Dana is here twice")).toBeNull();
  });

  it("CL-21: nobody yet: one sentence and one button, and nothing to search", () => {
    empty();
    mount();
    expect(screen.getByRole("button", { name: "Import contacts" })).toBeDefined();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("CL-22: nothing found keeps the search", () => {
    empty();
    window.history.pushState(null, "", "/contacts?q=smith");
    mount();
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "smith");
    expect(screen.queryByRole("button", { name: "Import contacts" })).toBeNull();
  });
});
