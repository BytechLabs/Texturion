/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { keys } from "./keys";
import { useUpdateNotificationPrefs } from "./notifications";
import type { NotificationPrefs } from "./types";

const { requests } = vi.hoisted(() => ({
  requests: [] as { body: unknown; resolve: (value: unknown) => void; reject: (error: Error) => void }[],
}));

vi.mock("./client", () => ({
  apiFetch: (_path: string, options: { body: unknown }) =>
    new Promise((resolve, reject) => {
      requests.push({ body: options.body, resolve, reject });
    }),
}));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1" }));

const BOTH_ON: NotificationPrefs = { email_enabled: true, push_enabled: true };
const EMAIL_OFF: NotificationPrefs = { ...BOTH_ON, email_enabled: false };
const BOTH_OFF: NotificationPrefs = { email_enabled: false, push_enabled: false };

function setUp() {
  const client = new QueryClient();
  const key = keys.notificationPrefs("co-1");
  client.setQueryData(key, BOTH_ON);
  const { result } = renderHook(() => useUpdateNotificationPrefs(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return {
    save: (next: NotificationPrefs) => act(() => result.current.mutate(next)),
    onScreen: () => client.getQueryData(key),
  };
}

beforeEach(() => {
  requests.length = 0;
});

describe(useUpdateNotificationPrefs, () => {
  it("sends two quick changes one after another, and never shows the first over the second", async () => {
    const { save, onScreen } = setUp();
    save(EMAIL_OFF);
    save(BOTH_OFF);
    await waitFor(() => expect(onScreen()).toEqual(BOTH_OFF));
    expect(requests.map((request) => request.body)).toEqual([EMAIL_OFF]);

    act(() => requests[0].resolve(EMAIL_OFF));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(onScreen()).toEqual(BOTH_OFF);
    expect(requests[1].body).toEqual(BOTH_OFF);
  });

  it("puts the switch back when a save is refused", async () => {
    const { save, onScreen } = setUp();
    save(EMAIL_OFF);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(onScreen()).toEqual(EMAIL_OFF);
    act(() => requests[0].reject(new Error("refused")));
    await waitFor(() => expect(onScreen()).toEqual(BOTH_ON));
  });
});
