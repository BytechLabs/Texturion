import { describe, expect, it } from "vitest";

import { newSecret, setUpAddress, stepOf } from "./authenticator";

/** "12345678901234567890", the secret of the examples in RFC 6238. */
const EXAMPLE = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("codes from an authenticator app", () => {
  it.each([
    [59, "287082"],
    [1_111_111_109, "081804"],
    [1_234_567_890, "005924"],
    [20_000_000_000, "353130"],
  ])("knows the code at %i seconds", async (seconds, code) => {
    await expect(stepOf(code, EXAMPLE, seconds * 1000)).resolves.toBe(Math.floor(seconds / 30));
  });

  it("allows for a clock that is half a minute off, and no more", async () => {
    await expect(stepOf("287082", EXAMPLE, 89_000)).resolves.toBe(1);
    await expect(stepOf("287082", EXAMPLE, 119_000)).resolves.toBeNull();
  });

  it.each(["", "28708", "2870822", "28708a", " 287082"])("refuses %j", async (code) => {
    await expect(stepOf(code, EXAMPLE, 59_000)).resolves.toBeNull();
  });

  it("makes a secret and an address every authenticator app reads", () => {
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(newSecret()).not.toBe(newSecret());
    expect(setUpAddress(EXAMPLE, "app.loonext.com", "a+b@example.com")).toBe(
      `otpauth://totp/app.loonext.com:a%2Bb%40example.com?algorithm=SHA1&digits=6&issuer=app.loonext.com&period=30&secret=${EXAMPLE}`,
    );
  });
});
