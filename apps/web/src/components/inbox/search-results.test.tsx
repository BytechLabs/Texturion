/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { SearchConversationHit, SearchResult } from "@/lib/api/types";

import { SearchResults } from "./search-results";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock(import("@/lib/api/client"), () => ({ apiFetch }));
vi.mock(import("@/lib/company/provider"), () => ({ useCompanyId: () => "company" }));
vi.mock("@/components/blocked/block-number", () => ({
  useBlockedNumber: (number: string) => ({ blocked: number === "+14165550199" ? { id: "b" } : undefined }),
}));
vi.mock(import("@/components/settings/settings-link-guard"), () => ({
  useCanOpenSettings: () => () => true,
}));

const time = "2026-11-17T12:00:00Z";
const emptyPage: SearchResult = {
  conversations: [],
  contacts: [],
  tasks: [],
  attachments: [],
  templates: [],
  voicemails: [],
  next_cursor: null,
};

function conversation(number: number): SearchConversationHit {
  return {
    id: `thread-${number}`,
    status: "open",
    is_spam: false,
    last_message_at: time,
    contact: { id: `contact-${number}`, name: `Customer ${number}`, phone_e164: "+14165550123" },
    matched_message_id: `message-${number}`,
    matched_at: time,
    direction: "inbound",
    snippet: "<b>Maple</b> Street",
  };
}

function openSearch(first: SearchResult, next?: SearchResult) {
  apiFetch.mockImplementation((_path, { searchParams }) =>
    Promise.resolve(searchParams.cursor ? next : first),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SearchResults q="Maple" listQuery="q=Maple" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

it("loads page two into the Inbox and keeps the first twenty conversations", async () => {
  openSearch(
    {
      ...emptyPage,
      conversations: Array.from({ length: 20 }, (_, index) => conversation(index + 1)),
      next_cursor: "page-two",
    },
    { ...emptyPage, conversations: [conversation(20), conversation(21)] },
  );

  await expect(screen.findByRole("link", { name: /Customer 20/ })).resolves.toBeInstanceOf(Element);
  fireEvent.click(screen.getByRole("button", { name: "More results" }));
  expect((await screen.findByRole("link", { name: /Customer 21/ })).getAttribute("href")).toBe(
    "/inbox/thread-21?q=Maple&message=message-21&find=Maple",
  );
  expect(screen.getAllByRole("link")).toHaveLength(21);
  expect(apiFetch.mock.calls[1][1].searchParams.cursor).toBe("page-two");
});

it("says who is blocked or opted out, on a text and on a contact", async () => {
  openSearch({
    ...emptyPage,
    conversations: [conversation(1), { ...conversation(2), opted_out: true }],
    contacts: [
      { id: "pat", name: "Pat Rivera", phone_e164: "+14165550199", opted_out: false },
      { id: "sam", name: "Sam Okafor", phone_e164: "+14165550144", opted_out: true },
    ],
  });

  expect((await screen.findByRole("link", { name: /Customer 2/ })).textContent).toContain("Opted out");
  expect(screen.getByRole("link", { name: /Customer 1/ }).textContent).not.toContain("Opted out");
  expect(screen.getByRole("link", { name: /Pat Rivera/ }).textContent).toContain("Blocked");
  expect(screen.getByRole("link", { name: /Pat Rivera/ }).getAttribute("href")).toBe("/inbox/new?q=Maple&contact=pat");
  expect(screen.getByRole("link", { name: /Sam Okafor/ }).getAttribute("href")).toBe("/contacts/sam");
});

it("opens a matched contact's thread and shows separate task and voicemail hits", async () => {
  openSearch({
    ...emptyPage,
    contacts: [{
      id: "pat",
      name: "Pat Rivera",
      phone_e164: "+14165550123",
      matched_line: "81 Maple Street",
      conversation: { id: "pat-thread", status: "open", last_message_at: time },
    }],
    tasks: [{
      id: "task",
      title: "Maple installation",
      conversation_id: null,
      done: false,
      matched_at: time,
    }, {
      id: "furnace",
      title: "Service the furnace",
      conversation_id: null,
      done: true,
      matched_at: time,
      matched_line: "Key at 81 Maple Street",
    }],
    voicemails: [{
      id: "voicemail",
      call_session_id: "call",
      contact_id: null,
      caller_e164: null,
      started_at: time,
      snippet: "Maple Street",
    }],
  });

  expect((await screen.findByRole("link", { name: /Pat Rivera.*81 Maple Street/ })).getAttribute("href")).toBe(
    "/inbox/pat-thread?q=Maple",
  );
  expect(screen.getByRole("link", { name: "Maple installation" }).getAttribute("href")).toBe("/tasks?task=task");
  expect(screen.getByRole("link", { name: /Service the furnace.*Done.*Key at 81 Maple Street/ }).getAttribute("href")).toBe("/tasks?task=furnace");
  expect(screen.getByRole("link", { name: /Voicemail.*Maple Street/ }).getAttribute("href")).toBe("/calls/call");
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).not.toContain(
    "/inbox/new?q=Maple&contact=pat",
  );

  fireEvent.click(screen.getByRole("radio", { name: "Tasks" }));
  expect(screen.queryByRole("link", { name: "Maple installation" })).not.toBeNull();
  expect(screen.queryByRole("link", { name: /Pat Rivera|Voicemail/ })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Texts" }));
  expect(screen.queryByText("No matches for “Maple”.")).not.toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Contacts" }));
  expect(screen.queryByRole("link", { name: /Pat Rivera/ })).not.toBeNull();
  expect(screen.queryByRole("link", { name: "Maple installation" })).toBeNull();
});
