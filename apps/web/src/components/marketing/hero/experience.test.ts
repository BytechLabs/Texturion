import { afterEach, describe, expect, it, vi } from "vitest";

import { experience, watchExperience } from "./experience";

describe("the receiver on different devices", () => {
  it.each([
    { deviceMemory: 2 },
    { hardwareConcurrency: 2 },
    { hardwareConcurrency: 4, deviceMemory: 4 },
    { connection: { saveData: true } },
    { connection: { effectiveType: "slow-2g" } },
    { connection: { effectiveType: "2g" } },
  ])("keeps the native two-section layout for %o", (device) => {
    expect(experience(device, false)).toBe("still");
  });

  it.each([
    { hardwareConcurrency: 4 },
    { deviceMemory: 4 },
    { connection: { effectiveType: "3g" } },
    { connection: { effectiveType: "4g", downlink: 1.5 } },
  ])("skips WebGL but keeps the scroll transition for %o", (device) => {
    expect(experience(device, false)).toBe("poster");
  });

  it("keeps the interactive version available when performance hints are absent", () => {
    expect(experience({}, false)).toBe("depth");
    expect(experience({ connection: { downlink: 0 } }, false)).toBe("depth");
    expect(experience({ deviceMemory: 0, hardwareConcurrency: 0 }, false)).toBe("depth");
  });

  it("respects a reduced experience even with a fast connection and hardware", () => {
    expect(experience({ deviceMemory: 8, hardwareConcurrency: 8 }, true)).toBe("still");
  });
});

describe("changes while the page is open", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("responds to device preferences and connectivity until the listener is released", () => {
    const connection = Object.assign(new EventTarget(), { effectiveType: "4g", saveData: false });
    const preferences = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("navigator", { connection });
    vi.stubGlobal("matchMedia", () => preferences);
    const apply = vi.fn();
    const stop = watchExperience(apply);
    connection.effectiveType = "3g";
    connection.dispatchEvent(new Event("change"));
    preferences.matches = true;
    preferences.dispatchEvent(new Event("change"));
    stop();
    connection.dispatchEvent(new Event("change"));
    preferences.dispatchEvent(new Event("change"));
    expect(apply.mock.calls).toEqual([["depth"], ["poster"], ["still"]]);
  });
});
