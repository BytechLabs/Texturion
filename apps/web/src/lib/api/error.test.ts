/**
 * The one word a route answers its own page with, beside the usual shape of a
 * refusal: read only where the answer is an object that carries it as text.
 */
import { describe, expect, it } from "vitest";

import { ApiError, parseErrorBody } from "./error";

describe("a refusal that is one word", () => {
  it("is kept beside the failure, which stays a failure nobody is told the words of", () => {
    const error = parseErrorBody(410, { refused: "ran_out" });
    expect(error).toBeInstanceOf(ApiError);
    expect(error.refused).toBe("ran_out");
    expect(error.code).toBe("internal_error");
    expect(error.status).toBe(410);
    expect(error.message).not.toContain("ran_out");
  });

  it.each([
    [{ refused: 7 }],
    [{ refused: ["ran_out"] }],
    [{ refused: { word: "ran_out" } }],
    [{ refused: null }],
    [{}],
    ["ran_out"],
    [["refused"]],
    [null],
    [undefined],
  ])("is not read off %j", (body) => {
    expect(parseErrorBody(410, body).refused).toBeUndefined();
  });

  it("is not read off a refusal of the usual shape, whose own words stand", () => {
    const error = parseErrorBody(409, { refused: "ran_out", error: { code: "conflict", message: "Not now." } });
    expect(error.refused).toBeUndefined();
    expect(error.code).toBe("conflict");
    expect(error.message).toBe("Not now.");
  });
});
