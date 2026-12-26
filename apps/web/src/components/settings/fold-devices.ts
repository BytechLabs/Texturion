import type { DeviceSession, SessionClient } from "@/lib/api/sessions";

/** A sign-in of the reader's own, or of a teammate, which comes without a user agent. */
export type SignIn = Pick<DeviceSession, "id" | "client" | "location" | "last_active_at"> &
  Partial<Pick<DeviceSession, "user_agent" | "current">>;

/** One line of the devices list: every sign-in on it reads the same. */
export interface FoldedDevice {
  sessionIds: string[];
  name: string;
  client: SessionClient;
  location: string | null;
  lastActiveAt: string;
  current: boolean;
}

/**
 * Somebody's devices as they are read: this one first and alone, then the rest by
 * latest activity, with sign-ins of the same name and place on one line.
 */
export function foldDevices(
  sessions: readonly SignIn[],
  nameOf: (session: SignIn) => string,
): FoldedDevice[] {
  const latestFirst = sessions.toSorted(
    (a, b) =>
      Number(b.current ?? false) - Number(a.current ?? false) || b.last_active_at.localeCompare(a.last_active_at),
  );
  const devices: FoldedDevice[] = [];
  for (const session of latestFirst) {
    const name = nameOf(session);
    const same = devices.find(
      (device) =>
        !device.current && !session.current && device.name === name && device.location === session.location,
    );
    if (same) {
      same.sessionIds.push(session.id);
      continue;
    }
    devices.push({
      sessionIds: [session.id],
      name,
      client: session.client,
      location: session.location,
      lastActiveAt: session.last_active_at,
      current: session.current ?? false,
    });
  }
  return devices;
}
