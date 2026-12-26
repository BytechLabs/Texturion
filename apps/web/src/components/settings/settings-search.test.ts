import { describe, expect, it } from "vitest";

import { settingPlace } from "./settings-search";

describe(settingPlace, () => {
  it("names the page a setting is on", () => {
    expect(settingPlace("Lock the app", "Devices", "Your account")).toBe("Devices");
  });

  it("names the group instead when the setting has the page's own name", () => {
    expect(settingPlace("Numbers", "Numbers", "Phone")).toBe("Phone");
  });

  it("says nothing rather than the title again", () => {
    expect(settingPlace("Billing", "Billing", "billing")).toBeNull();
  });
});
