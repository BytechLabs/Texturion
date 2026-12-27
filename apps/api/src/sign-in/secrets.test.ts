import { describe, expect, it } from "vitest";

import { decrypt, encrypt, keyedHash, sameBytes, signInOf, toHex } from "./secrets";
import type { SignIn } from "./secrets";
import { publicKeys, readRefreshToken } from "./tokens";
import type { Env } from "../env";

const signIn: SignIn = { connectionString: "", keys: "[]", secret: "a".repeat(64) };
const other: SignIn = { ...signIn, secret: "b".repeat(64) };

describe("what protects a sign-in", () => {
  it("opens a sealed secret with the right key only, and never seals it the same way twice", async () => {
    const sealed = await encrypt(signIn, "JBSWY3DP");
    expect(sealed).not.toContain("JBSWY3DP");
    await expect(encrypt(signIn, "JBSWY3DP")).resolves.not.toBe(sealed);
    await expect(decrypt(signIn, sealed)).resolves.toEqual({ text: "JBSWY3DP", sealed: true });
    await expect(decrypt(other, sealed)).rejects.toMatchObject({ name: "OperationError" });
  });

  it("still reads a secret from before they were sealed", async () => {
    await expect(decrypt(signIn, "JBSWY3DP")).resolves.toEqual({ text: "JBSWY3DP", sealed: false });
  });

  it("hashes differently for every purpose and every secret", async () => {
    const hashes = [
      await keyedHash(signIn, "code", "1"),
      await keyedHash(signIn, "password", "1"),
      await keyedHash(other, "code", "1"),
    ].map(toHex);
    expect(new Set(hashes).size).toBe(3);
  });

  it("compares by what is in them", () => {
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1]))).toBe(false);
  });

  it.each(["", ".", "a.b.c", "%%%", "A".repeat(500)])("takes %j for no refresh token of ours", async (token) => {
    await expect(readRefreshToken(signIn, token)).resolves.toBeNull();
  });

  it("is off without the database, and refuses to run half set up", () => {
    const connected = { AUTH_DB: { connectionString: "postgres://" } } as Env;
    expect(signInOf({} as Env)).toBeNull();
    expect(() => signInOf(connected)).toThrow("SIGN_IN_KEYS and SIGN_IN_SECRET");
  });

  it("refuses a public key where a private one belongs", () => {
    const keys = JSON.stringify([{ kty: "EC", crv: "P-256", kid: "1", x: "x", y: "y" }]);
    expect(() => publicKeys({ ...signIn, keys })).toThrow("private P-256");
  });
});
