import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import CallPage from "./calls/[sessionId]/page";
import ContactLayout from "./contacts/[id]/layout";
import ThreadPage from "./inbox/[conversationId]/page";
import TaskPage from "./tasks/[id]/page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("@/components/thread/thread-view", () => ({ ThreadView: () => null }));
vi.mock("@/components/tasks/task-route-panel", () => ({ TaskRoutePanel: () => null }));
vi.mock("@/components/calls/call-detail", () => ({ CallDetail: () => null }));

const ID = "25e4f67a-8a48-4e7f-a549-f0547ee4989e";

const ROUTES: [string, (id: string) => Promise<unknown>][] = [
  ["inbox", (id) => ThreadPage({ params: Promise.resolve({ conversationId: id }) })],
  ["tasks", (id) => TaskPage({ params: Promise.resolve({ id }) })],
  ["calls", (id) => CallPage({ params: Promise.resolve({ sessionId: id }) })],
  ["contacts", (id) => ContactLayout({ children: <p />, params: Promise.resolve({ id }) })],
];

describe.each(ROUTES)("/%s/[id]", (_route, open) => {
  it("opens a record id", async () => {
    expect((await open(ID)) as ReactElement).toBeTruthy();
  });

  it.each(["..%2Fbilling%2Fpause%3F", "../settings", "..", "abc-123", `${ID}?x=1`, `${ID}/read`])(
    "shows the not-found page for %s",
    async (id) => {
      await expect(open(id)).rejects.toThrow("not found");
    },
  );
});
