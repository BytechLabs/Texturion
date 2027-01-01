import { expect, it } from "vitest";

import { items } from "./database";
import { forField, fromField, stamp } from "./time";

it.each([
  ["America/Toronto", "2027-01-02T10:00", "2027-01-02T15:00:00.000Z"],
  ["America/Toronto", "2027-07-02T10:00", "2027-07-02T14:00:00.000Z"],
  ["America/St_Johns", "2027-01-02T00:05", "2027-01-02T03:35:00.000Z"],
])("reads a time as the clock in %s, and shows the same one", (zone, text, instant) => {
  expect(fromField(text, zone)).toBe(instant);
  expect(forField(instant, zone)).toBe(text);
});
it.each(["", "tomorrow", "2027-01-02", "2027-01-02T10:00:00Z", "2027-01-02T10:00\n"])("takes %j for no time", (text) => {
  expect(fromField(text, "America/Toronto")).toBeNull();
});
it("writes a time without odd spaces", () => {
  expect(stamp("2027-01-02T19:10:00Z", "America/Toronto")).toBe("Jan 2, 2027, 2:10 PM");
});
it("reads a list as Postgres writes it", () => {
  expect(items(null)).toEqual([]);
  expect(items("{}")).toEqual([]);
  expect(items(String.raw`{a@example.com,"b, c","d \"e\" \\ f"}`)).toEqual(["a@example.com", "b, c", String.raw`d "e" \ f`]);
});
