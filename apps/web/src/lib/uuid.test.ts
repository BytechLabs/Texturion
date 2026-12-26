import { expect, it } from "vitest";

import { isUuid, uuidOrNull } from "./uuid";

const ID = "25e4f67a-8a48-4e7f-a549-f0547ee4989e";

it("accepts a UUID in either case", () => {
  expect(isUuid(ID)).toBe(true);
  expect(uuidOrNull(ID.toUpperCase())).toBe(ID.toUpperCase());
});

it.each(["", "new", `${ID}/read`, `../${ID}`, `${ID}\n`, null, undefined])("rejects %j", (value) => {
  expect(uuidOrNull(value)).toBeNull();
});
