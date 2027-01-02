import { describe, expect, it } from "vitest";

import { registrationPhone, registrationPostalCode, registrationTaxId } from "./registration-details";

describe("the details US carriers check", () => {
  it.each([
    ["US", "12-3456789", "12-3456789"],
    ["US", " 123456789 ", "12-3456789"],
    ["US", "123 45 6789", "12-3456789"],
    ["US", "12\u20133456789", "12-3456789"],
    ["US", "12345678", null],
    ["US", "12-34567890", null],
    ["US", "ABCDEFGHI", null],
    ["CA", "123456789", "123456789"],
    ["CA", "123456789RT0001", "123456789"],
    ["CA", "12345 6789 rt0001", "123456789"],
    ["CA", "BC1234567", "BC1234567"],
    ["CA", "1234567", null],
  ] as const)("reads the %s tax number %s as %s", (country, typed, expected) => {
    expect(registrationTaxId(country, typed)).toBe(expected);
  });

  it.each([
    ["US", "78701", "78701"],
    ["US", "78701-1234", "78701"],
    ["US", "787011234", "78701"],
    ["US", "7870", null],
    ["US", "L3Y 1A1", null],
    ["CA", "l3y1a1", "L3Y 1A1"],
    ["CA", "L3Y-1A1", "L3Y 1A1"],
    ["CA", "D3Y 1A1", null],
    ["CA", "78701", null],
  ] as const)("reads the %s postal code %s as %s", (country, typed, expected) => {
    expect(registrationPostalCode(country, typed)).toBe(expected);
  });

  it.each([
    ["(512) 555-0182", "+15125550182"],
    ["+1 800 555 0182", "+18005550182"],
    ["555-0182", null],
    ["(000) 000-0000", null],
  ])("reads the phone number %s as %s", (typed, expected) => {
    expect(registrationPhone(typed)).toBe(expected);
  });
});
