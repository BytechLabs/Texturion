import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { isApplePrivateRelay, isEmailChanged, linkedAccountsName } from "./identities";

describe("the accounts somebody signs in with", () => {
  const t = makeTranslate("en");

  it("names one, both, or neither", () => {
    expect(linkedAccountsName(["google"], t)).toBe("Google");
    expect(linkedAccountsName(["apple"], t)).toBe("Apple");
    expect(linkedAccountsName(["google", "apple"], t)).toBe("Google or Apple");
    expect(linkedAccountsName([], t)).toBeNull();
  });
});

describe("isApplePrivateRelay (D18 §1.8)", () => {
  it("detects the Apple relay domain, case-insensitively", () => {
    expect(isApplePrivateRelay("abc123@privaterelay.appleid.com")).toBe(true);
    expect(isApplePrivateRelay("ABC@PrivateRelay.AppleID.com")).toBe(true);
  });

  it("is false for real inboxes and empty input", () => {
    expect(isApplePrivateRelay("sam@company.com")).toBe(false);
    expect(isApplePrivateRelay("sam@appleid.com")).toBe(false);
    expect(isApplePrivateRelay(null)).toBe(false);
    expect(isApplePrivateRelay(undefined)).toBe(false);
    expect(isApplePrivateRelay("not-an-email")).toBe(false);
  });
});

describe("a new address", () => {
  it("is true only when the normalized address differs", () => {
    expect(isEmailChanged("sam@old.com", "new@company.com")).toBe(true);
    expect(isEmailChanged("sam@old.com", "SAM@OLD.COM")).toBe(false);
    expect(isEmailChanged("sam@old.com", "  sam@old.com ")).toBe(false);
  });

  it("treats an empty new email as unchanged (no pointless confirm email)", () => {
    expect(isEmailChanged("sam@old.com", "")).toBe(false);
    expect(isEmailChanged("sam@old.com", "   ")).toBe(false);
  });

  it("allows setting an email when none exists yet", () => {
    expect(isEmailChanged(null, "sam@company.com")).toBe(true);
    expect(isEmailChanged(undefined, "sam@company.com")).toBe(true);
  });
});
