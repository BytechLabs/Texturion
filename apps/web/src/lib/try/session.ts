import { REALTIME_SUBSCRIBE_STATES } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

import { COMPANY, YOU } from "./ids";

type Heard = (message: { payload: unknown }) => void;
const listeners = new Map<object, { event: string; heard: Heard }[]>();

/** Tells the open pages that something changed in the sample business. */
export function announce(event: string, payload: Record<string, unknown>): void {
  for (const { event: wanted, heard } of [...listeners.values()].flat()) {
    if (wanted === event) heard({ payload });
  }
}

function channel(topic: string) {
  const self = {
    on(type: string, { event }: { event: string }, heard: Heard) {
      if (type === "broadcast" && topic === `company:${COMPANY}`) {
        listeners.set(self, [...(listeners.get(self) ?? []), { event, heard }]);
      }
      return self;
    },
    subscribe(said?: (status: REALTIME_SUBSCRIBE_STATES) => void) {
      said?.(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
      return self;
    },
    track: () => Promise.resolve("ok"),
    untrack: () => Promise.resolve("ok"),
    presenceState: () => ({}),
  };
  return self;
}

const session = {
  // Never leaves the browser. The app reads from it who is signed in.
  access_token: `try.${btoa(JSON.stringify({ sub: YOU }))}.try`,
  user: { id: YOU },
};

/** Signed in to the sample business, with the few parts of the real client its pages use. */
export const tryClient = {
  auth: {
    getSession: () => Promise.resolve({ data: { session }, error: null }),
    refreshSession: () => Promise.resolve({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signOut: () => Promise.resolve({ error: null }),
  },
  realtime: { setAuth: () => Promise.resolve(), isConnected: () => true },
  channel,
  removeChannel(gone: object) {
    listeners.delete(gone);
    return Promise.resolve("ok");
  },
} as unknown as SupabaseClient;
