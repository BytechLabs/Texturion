/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PushPhase } from "@/lib/push/use-push-subscription";

import { PushSetting } from "./push-setting";

const { device } = vi.hoisted(() => ({
  device: {
    phase: "idle",
    error: null as string | null,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  },
}));

vi.mock("@/lib/push/use-push-subscription", () => ({
  usePushSubscription: () => device,
}));

beforeEach(() => {
  device.error = null;
  device.subscribe.mockReset();
  device.unsubscribe.mockReset();
});
afterEach(cleanup);

function show(phase: PushPhase, enabled: boolean) {
  device.phase = phase;
  const onEnable = vi.fn();
  const confirmOff = vi.fn();
  render(<PushSetting enabled={enabled} onEnable={onEnable} confirmOff={confirmOff} />);
  return { onEnable, confirmOff };
}

const deviceSwitch = () => screen.getByRole("switch", { name: "Notifications on this device" });
const isOn = () => deviceSwitch().getAttribute("aria-checked");

describe(PushSetting, () => {
  it("is on only while notifications arrive on this device", () => {
    for (const [phase, enabled, shown] of [
      ["subscribed", true, "true"],
      ["idle", true, "false"],
      ["subscribed", false, "false"],
    ] as const) {
      show(phase, enabled);
      expect(isOn(), phase).toBe(shown);
      cleanup();
    }
  });

  it("turns on this device in the same press as push itself", () => {
    const { onEnable } = show("idle", false);
    fireEvent.click(deviceSwitch());
    expect(onEnable).toHaveBeenCalledOnce();
    expect(device.subscribe).toHaveBeenCalledOnce();
  });

  it("waits until it knows about this device, so a press never does half of it", () => {
    show("initializing", false);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("turns on this device without touching push that is on already", () => {
    const { onEnable } = show("idle", true);
    fireEvent.click(deviceSwitch());
    expect(device.subscribe).toHaveBeenCalledOnce();
    expect(onEnable).not.toHaveBeenCalled();
  });

  it("does not ask a browser that is already on, or that has refused", () => {
    for (const phase of ["subscribed", "denied", "unsupported"] as const) {
      show(phase, false);
      fireEvent.click(deviceSwitch());
      cleanup();
    }
    expect(device.subscribe).not.toHaveBeenCalled();
  });

  it("silences only this device, once that is confirmed", () => {
    const { confirmOff } = show("subscribed", true);
    fireEvent.click(deviceSwitch());
    expect(device.unsubscribe).not.toHaveBeenCalled();
    confirmOff.mock.calls[0][0]();
    expect(device.unsubscribe).toHaveBeenCalledOnce();
  });

  it("shows no switch in a browser that blocks them, and says how to allow them", () => {
    show("denied", true);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("Blocked")).toBeDefined();
    expect(screen.getByText(/Allow notifications for this site/)).toBeDefined();
  });

  it("shows no switch in a browser that can't have them", () => {
    show("unsupported", true);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText(/doesn't support push notifications/)).toBeDefined();
  });
});
