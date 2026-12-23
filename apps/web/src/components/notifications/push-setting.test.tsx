/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PushPhase } from "@/lib/push/use-push-subscription";

import { PushSetting } from "./push-setting";

const { device } = vi.hoisted(() => ({
  device: {
    phase: "idle",
    subscribed: false,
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
  device.subscribed = phase === "subscribed" || phase === "unsubscribing";
  const onChange = vi.fn();
  render(<PushSetting enabled={enabled} onChange={onChange} />);
  return onChange;
}

const pushSwitch = () => screen.getByRole("switch", { name: "Push notifications" });

describe(PushSetting, () => {
  it("turns on this device in the same press as push itself", () => {
    const onChange = show("idle", false);
    fireEvent.click(pushSwitch());
    expect(onChange).toHaveBeenCalledWith(true);
    expect(device.subscribe).toHaveBeenCalledOnce();
  });

  it("does not ask a browser that is already on, or that has refused", () => {
    for (const phase of ["subscribed", "denied", "unsupported"] as const) {
      show(phase, false);
      fireEvent.click(pushSwitch());
      cleanup();
    }
    expect(device.subscribe).not.toHaveBeenCalled();
  });

  it("leaves this device alone when push is turned off", () => {
    const onChange = show("subscribed", true);
    fireEvent.click(pushSwitch());
    expect(onChange).toHaveBeenCalledWith(false);
    expect(device.unsubscribe).not.toHaveBeenCalled();
  });

  it("says when push is on but this device is not, with the way to fix it", () => {
    show("idle", true);
    expect(screen.getByText("Off for this device.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Turn on here" }));
    expect(device.subscribe).toHaveBeenCalledOnce();
  });

  it("can silence one device without silencing the others", () => {
    const onChange = show("subscribed", true);
    fireEvent.click(screen.getByRole("button", { name: "Turn off here" }));
    expect(device.unsubscribe).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("explains a block, and offers no button that cannot work", () => {
    show("denied", true);
    expect(screen.getByText(/blocked for Loonext in this browser/)).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says nothing about this device while push is off", () => {
    show("idle", false);
    expect(screen.queryByText("Off for this device.")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
