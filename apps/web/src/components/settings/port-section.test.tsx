/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PortSection } from "./port-section";

/**
 * realtime-js's channel registry: `channel(topic)` hands back the channel the
 * client already holds for that topic, which here is the RealtimeProvider's.
 */
const realtime = vi.hoisted(() => {
  const live = new Map<string, unknown>();
  const channel = (topic: string) => {
    const existing = live.get(topic);
    if (existing) return existing;
    const created = {
      topic,
      on: () => created,
      subscribe: () => created,
    };
    live.set(topic, created);
    return created;
  };
  return {
    live,
    client: {
      channel,
      removeChannel: (target: { topic: string }) => {
        live.delete(target.topic);
        return Promise.resolve("ok");
      },
      getChannels: () => [...live.values()],
      realtime: { setAuth: () => Promise.resolve() },
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        getSession: () => Promise.resolve({ data: { session: { access_token: "token" } } }),
      },
    },
  };
});

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => realtime.client,
  getAccessToken: () => Promise.resolve("token"),
}));

vi.mock("@/lib/api/porting", () => ({
  usePortRequests: () => ({
    isError: false,
    data: {
      data: [
        { id: "port_1", phone_e164: "+14165550142", status: "in-process" },
      ],
    },
  }),
}));
vi.mock("@/components/settings/port-card", () => ({
  PortCard: ({ port }: { port: { phone_e164: string } }) => (
    <p>{port.phone_e164}</p>
  ),
}));

afterEach(cleanup);

describe("PortSection and the realtime socket", () => {
  it("leaves the app-wide company channel alone when it mounts and unmounts", async () => {
    // realtime-js answers channel("company:{id}") with the provider's own channel, so removing it silences the app.
    realtime.live.clear();
    realtime.client.channel("company:co_1");
    const before = realtime.client.getChannels();
    const queryClient = new QueryClient();

    const view = render(
      <QueryClientProvider client={queryClient}>
        <PortSection country="CA" numbers={[]} />
      </QueryClientProvider>,
    );
    await act(async () => {});
    expect(view.queryByText("+14165550142")).not.toBeNull();
    view.unmount();
    await act(async () => {});

    expect(realtime.client.getChannels()).toEqual(before);
  });
});
