/** @vitest-environment happy-dom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useConversationPresence } from "./presence";

const { realtime } = vi.hoisted(() => ({
  realtime: {
    state: {} as unknown,
    sync: () => {},
    status: (_status: string) => {},
  },
}));

vi.mock("@/lib/api/team", () => ({
  useActiveMembers: () => [
    { user_id: "me", display_name: "Ana" },
    { user_id: "sam", display_name: "Sam Ortiz" },
  ],
}));
vi.mock("@/i18n/provider", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("@/lib/supabase/browser", () => {
  const channel = {
    on: (_type: string, _filter: unknown, listener: () => void) => {
      realtime.sync = listener;
      return channel;
    },
    subscribe: (listener: (status: string) => void) => {
      realtime.status = listener;
      return channel;
    },
    track: async () => "ok",
    untrack: async () => "ok",
    presenceState: () => realtime.state,
  };
  return { getSupabaseBrowser: () => ({ channel: () => channel, removeChannel: async () => "ok" }) };
});

function viewersFor(state: unknown) {
  const { result } = renderHook(() =>
    useConversationPresence({
      companyId: "company",
      phoneNumberId: "number",
      conversationId: "conversation",
      selfUserId: "me",
      displayName: "Ana",
    }),
  );
  act(() => realtime.status("SUBSCRIBED"));
  realtime.state = state;
  act(() => realtime.sync());
  return result.current.viewers;
}

const at = Date.now();
const sam = { user_id: "sam", display_name: "Sam", conversation_id: "conversation", at, typing: true };

beforeEach(() => {
  realtime.state = {};
});
afterEach(cleanup);

it("names a teammate from the member list, whatever their client sent", () => {
  expect(viewersFor({ sam: [{ ...sam, display_name: "The owner" }] })).toEqual([
    { user_id: "sam", display_name: "Sam Ortiz", typing: true },
  ]);
});

it("leaves out anyone who is not a teammate", () => {
  expect(viewersFor({ stranger: [{ ...sam, user_id: "stranger" }] })).toEqual([]);
});

it("keeps rendering when an entry has the wrong shape", () => {
  expect(viewersFor({ sam: [{ ...sam, display_name: 7 }, null, sam] })).toHaveLength(1);
});
