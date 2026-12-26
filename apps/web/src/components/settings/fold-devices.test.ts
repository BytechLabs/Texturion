import { describe, expect, it } from "vitest";

import type { DeviceSession } from "@/lib/api/sessions";
import { foldDevices } from "./fold-devices";

function session(id: string, over: Partial<DeviceSession> = {}): DeviceSession {
  return {
    id,
    client: "web",
    user_agent: "Chrome on Windows",
    location: "Toronto, Ontario, CA",
    signed_in_at: "2026-07-01T09:00:00.000Z",
    last_active_at: "2026-07-20T09:00:00.000Z",
    current: false,
    ...over,
  };
}

function fold(sessions: DeviceSession[]) {
  return foldDevices(sessions, (row) => row.user_agent ?? "Web browser");
}

describe(foldDevices, () => {
  it("puts sign-ins of the same name and place on one line with the latest time", () => {
    const devices = fold([
      session("old"),
      session("new", { last_active_at: "2026-07-28T09:00:00.000Z" }),
      session("elsewhere", { location: "Hamilton, Ontario, CA" }),
      session("another browser", { user_agent: "Safari on Mac" }),
    ]);
    expect(devices.map((device) => device.sessionIds)).toEqual([
      ["new", "old"],
      ["elsewhere"],
      ["another browser"],
    ]);
    expect(devices[0].lastActiveAt).toBe("2026-07-28T09:00:00.000Z");
  });

  it("keeps this device first and alone, whatever its activity", () => {
    const devices = fold([
      session("twin", { last_active_at: "2026-07-28T09:00:00.000Z" }),
      session("this one", { current: true, last_active_at: "2026-07-02T09:00:00.000Z" }),
      session("second twin"),
    ]);
    expect(devices.map((device) => device.sessionIds)).toEqual([
      ["this one"],
      ["twin", "second twin"],
    ]);
  });

  it("keeps a sign-in from an unknown place apart from one that has a place", () => {
    const devices = fold([session("known"), session("unknown", { location: null })]);
    expect(devices).toHaveLength(2);
  });

  it("leaves an empty list empty", () => {
    expect(fold([])).toEqual([]);
  });
});
