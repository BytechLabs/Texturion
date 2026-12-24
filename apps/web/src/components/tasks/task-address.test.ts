import { describe, expect, it } from "vitest";

import { addressLine, readAddress } from "./task-address";

const parts = (over: object) => ({
  street: null, unit: null, city: null, state: null, postal_code: null, country: null, ...over,
});

describe(readAddress, () => {
  it.each([
    ["14 Birch Lane", { street: "14 Birch Lane" }],
    ["14 Birch Lane, Napa", { street: "14 Birch Lane", city: "Napa" }],
    ["14 Birch Lane, Napa, CA 94559", { street: "14 Birch Lane", city: "Napa", state: "CA", postal_code: "94559" }],
    ["14 Birch Lane, Napa CA 94559", { street: "14 Birch Lane", city: "Napa", state: "CA", postal_code: "94559" }],
    ["88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada",
      { street: "88 Alder St", unit: "Apt 4B", city: "Toronto", state: "ON", postal_code: "M5V 2T6", country: "Canada" }],
    ["12 rue Principale, bureau 3, Montréal, Québec H2X 1Y4",
      { street: "12 rue Principale", unit: "bureau 3", city: "Montréal", state: "Québec", postal_code: "H2X 1Y4" }],
    ["1 Main St, Washington, DC 20001", { street: "1 Main St", city: "Washington", state: "DC", postal_code: "20001" }],
    ["5 Fifth Ave, New York", { street: "5 Fifth Ave", city: "New York" }],
    ["Gate 3, 88 Alder St, Napa", { street: "Gate 3, 88 Alder St", city: "Napa" }],
    ["14 Birch Lane\nNapa, CA", { street: "14 Birch Lane", city: "Napa", state: "CA" }],
  ])("reads %j", (line, expected) => {
    expect(readAddress(line)).toEqual(parts(expected));
  });

  it("is nothing for a blank line", () => {
    expect(readAddress(" , ")).toBeNull();
  });

  it.each(["14 Birch Lane, Napa, CA 94559", "88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada"])(
    "reads back what it shows: %s",
    (line) => {
      const read = readAddress(line);
      expect(read && addressLine(read)).toBe(line);
    },
  );
});
