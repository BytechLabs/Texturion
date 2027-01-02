/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { keys } from "@/lib/api/keys";
import type { ConversationListItem } from "@/lib/api/types";

import {
  addUnansweredText, closeComposerDrafts, markTextFailed, openComposerDraftsFor, removeUnansweredText,
} from "@/lib/messaging/composer-drafts";
import { ConversationRow } from "./conversation-row";

vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("@/components/blocked/block-number", () => ({ useBlockedNumber: () => ({ blocked: blocked.current }) }));
vi.mock("@/components/thread/conversation-actions", () => ({
  useConversationActions: () => ({ actions: [], dialogs: null }),
}));
vi.mock(import("./member-avatar"), async (importOriginal) => ({
  ...await importOriginal(),
  useMemberNames: () => new Map([["member-1", "Sam"]]),
}));

const blocked = vi.hoisted(() => ({ current: undefined as { id: string } | undefined }));

const AT = "2026-11-01T12:00:00Z";
const ROW: ConversationListItem = {
  id: "conversation-1",
  company_id: "company-1",
  contact_id: "contact-1",
  phone_number_id: "line-1",
  status: "open",
  is_spam: true,
  assigned_user_id: "member-1",
  pinned_at: AT,
  pinned_by_user_id: "member-1",
  emergency_at: AT,
  muted: true,
  closed_at: null,
  created_at: AT,
  updated_at: AT,
  last_message_at: AT,
  contact: { id: "contact-1", name: "Dana", phone_e164: "+14165550100" },
  tags: [{ id: "tag-1", name: "Heating", color: null }],
  unread: true,
  last_message: null,
};

afterEach(cleanup);

it.each([
  { locale: "en", name: "Conversation with Dana, urgent, unread, pinned, muted, assigned to Sam, spam, tagged Heating" },
  { locale: "fr-CA", name: "Conversation avec Dana, urgente, non lue, épinglée, en sourdine, assignée à Sam, pourriel, étiquetée Heating" },
])("announces the row's visible state in $locale", ({ locale, name }) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale={locale}>
        <ConversationRow conversation={ROW} active={false} spamView />
      </LocaleProvider>
    </QueryClientProvider>,
  );

  const link = screen.getByRole("link", { name: `${name}. (416) 555-0100` });
  expect(link.getAttribute("href")).toBe("/inbox/conversation-1");
});

it("shows a blocked number as one", () => {
  blocked.current = { id: "b-1" };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale="en">
        <ConversationRow conversation={ROW} active={false} spamView={false} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  blocked.current = undefined;
  expect(screen.getByText("Blocked")).toBeInstanceOf(Element);
  expect(screen.getByRole("link").getAttribute("aria-label")).toContain(", blocked");
});

it("shows a text that is stuck here in place of the last message", () => {
  localStorage.clear();
  openComposerDraftsFor("user-1");
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale="en">
        <ConversationRow conversation={{ ...ROW, emergency_at: null }} active={false} spamView={false} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  const label = () => screen.getByRole("link").getAttribute("aria-label");
  act(() => { addUnansweredText("user-1", ROW.id, { key: "k", body: "On my way.", media: [] }); });
  expect(label()).not.toContain("Not sent");
  act(() => { markTextFailed("user-1", ROW.id, "k"); });
  expect(label()).toContain(". Not sent. On my way.");
  act(() => removeUnansweredText("user-1", ROW.id, "k"));
  expect(label()).not.toContain("Not sent");
  act(closeComposerDrafts);
});

it("says when a first text is due", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale="en">
        <ConversationRow conversation={{ ...ROW, first_text_at: "2030-01-15T13:00:00Z" }} active={false} spamView={false} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  expect(screen.getByText(/^Scheduled: /u).textContent).toContain("2030");
});

const timestamp = "2026-11-17T20:00:00.000Z";
const conversation: ConversationListItem = {
  id: "thread",
  company_id: "workspace",
  contact_id: "customer",
  phone_number_id: "line",
  status: "open",
  is_spam: false,
  assigned_user_id: null,
  pinned_at: null,
  pinned_by_user_id: null,
  last_message_at: timestamp,
  closed_at: null,
  emergency_at: null,
  created_at: timestamp,
  updated_at: timestamp,
  contact: { id: "customer", name: "Dana", phone_e164: "+16135550100" },
  tags: [],
  unread: false,
  last_message: {
    id: "incoming",
    direction: "inbound",
    body: "Did you get my text?",
    created_at: timestamp,
    has_attachments: false,
    attachment_count: 0,
    attachment_kind: null,
  },
};

describe("ConversationRow delivery state", () => {
  it.each([["en", "A text wasn't delivered"], ["fr-CA", "Un texto n'a pas été livré"]])(
    "says that a text of ours failed under a newer one from the customer in %s",
    (locale, label) => {
      const queryClient = new QueryClient();
      const row = (lastOutboundFailedAt: string | null) => (
        <QueryClientProvider client={queryClient}>
          <LocaleProvider userLocale={locale}>
            <ConversationRow
              conversation={{ ...conversation, last_outbound_failed_at: lastOutboundFailedAt }}
              active={false}
              spamView={false}
            />
          </LocaleProvider>
        </QueryClientProvider>
      );
      const { rerender } = render(row(timestamp));
      expect(screen.getByText(label)).toBeInstanceOf(Element);
      expect(screen.getByRole("link", { name: new RegExp(label) })).toBeInstanceOf(Element);
      expect(screen.getByText("Did you get my text?")).toBeInstanceOf(Element);

      rerender(row(null));
      expect(screen.queryByText(label)).toBeNull();
    },
  );

  it("stands in front of the words when they are the ones that failed", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConversationRow
          conversation={{
            ...conversation,
            last_outbound_failed_at: timestamp,
            last_message: { ...conversation.last_message!, direction: "outbound", body: "On our way" },
          }}
          active={false}
          spamView={false}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Not delivered")).toBeInstanceOf(Element);
    expect(screen.queryByText("A text wasn't delivered")).toBeNull();
  });
});

describe("a row beside the conversation it is for", () => {
  const queryKey = keys.conversations.detail("company-1", ROW.id);
  const message = (body: string) => ({ messages: { data: [{ id: body, body, direction: "outbound", created_at: "2026-11-02T12:00:00Z" }] } });

  function OpenConversation({ load }: { load: () => Promise<unknown> }) {
    useQuery({ queryKey, queryFn: load });
    return null;
  }

  it("shows the latest message and lets the conversation refresh", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const load = vi.fn(async () => message("On our way"));
    const page = (active: boolean) => (
      <QueryClientProvider client={client}>
        <OpenConversation load={load} />
        <ConversationRow conversation={ROW} active={active} spamView />
      </QueryClientProvider>
    );
    const { rerender } = render(page(false));
    await screen.findByText(/On our way/);

    rerender(page(true));
    load.mockResolvedValue(message("All done"));
    await client.invalidateQueries({ queryKey });

    await waitFor(() => screen.getByText(/All done/));
    expect(load).toHaveBeenCalledTimes(2);
  });
});

it("names the colleague whose text arrived while the list was open", () => {
  const client = new QueryClient();
  client.setQueryData(keys.me, { user_id: "user-1" });
  const row = (by: string | null) => ({
    ...ROW,
    last_message: {
      id: "m1", direction: "outbound" as const, body: "On my way", created_at: AT, sent_by_user_id: by,
      has_attachments: false, attachment_count: 0, attachment_kind: null,
    },
  });
  const show = (by: string | null) => (
    <QueryClientProvider client={client}>
      <LocaleProvider userLocale="en">
        <ConversationRow conversation={row(by)} active={false} spamView={false} />
      </LocaleProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(show("member-1"));
  const label = () => screen.getByRole("link").getAttribute("aria-label");
  expect(label()).toContain(". Sam: On my way");
  rerender(show("user-1"));
  expect(label()).toContain(". You: On my way");
  rerender(show("somebody-who-left"));
  expect(label()).toContain(". Teammate: On my way");
});
