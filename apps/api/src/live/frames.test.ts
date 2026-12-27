import { expect, it } from "vitest";

import { readFrame, writeFrame } from "./frames";

const frame = { joinRef: "1", ref: "2", topic: "t", event: "e", payload: { a: 1 } };

it.each([1, 2] as const)("reads back what it writes in version %i", (version) => {
  expect(readFrame(version, writeFrame(version, frame))).toEqual(frame);
});

it.each(["", "nonsense", "null", "7", "{}", "[]", '["1","2",3,"e",{}]'])(
  "takes %j for no message at all",
  (message) => {
    expect(readFrame(1, message)).toBeNull();
    expect(readFrame(2, message)).toBeNull();
  },
);
