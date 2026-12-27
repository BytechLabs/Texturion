import { hash } from "bcryptjs";
import { describe, expect, it } from "vitest";

import { keyRecoveryCode, sealAuthenticator, sealPassword } from "../../../../scripts/amazon/seal-sign-ins.mjs";
import { isPassword } from "./passwords";
import { decrypt, encrypt, hashOf, keyedHash, newToken, sameBytes, signInOf, toHex } from "./secrets";
import type { SignIn } from "./secrets";
import { publicKeys, readRefreshToken } from "./tokens";
import type { Env } from "../env";

const signIn: SignIn = { connectionString: "", keys: "[]", secret: "a".repeat(64) };
const other: SignIn = { ...signIn, secret: "b".repeat(64) };

describe("what protects a sign-in", () => {
  it("opens a sealed secret with the right key only, and never seals it the same way twice", async () => {
    const sealed = await encrypt(signIn, "factor", "JBSWY3DP");
    expect(sealed).not.toContain("JBSWY3DP");
    await expect(encrypt(signIn, "factor", "JBSWY3DP")).resolves.not.toBe(sealed);
    await expect(decrypt(signIn, "factor", sealed)).resolves.toBe("JBSWY3DP");
    await expect(decrypt(other, "factor", sealed)).rejects.toMatchObject({ name: "OperationError" });
    await expect(decrypt(signIn, "moved-password", sealed)).rejects.toMatchObject({ name: "OperationError" });
    await expect(decrypt(signIn, "factor", "JBSWY3DP")).rejects.toThrow("not sealed by us");
  });

  it("knows its own tokens from made-up ones, without asking anybody", async () => {
    const token = await newToken(signIn);
    expect(token).toMatch(/^[\w-]{43}$/);
    const stored = await hashOf(signIn, token);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    await expect(hashOf(signIn, token)).resolves.toBe(stored);
    await expect(hashOf(other, token)).resolves.toBeNull();
    const changed = (token.startsWith("A") ? "B" : "A") + token.slice(1);
    for (const madeUp of ["", "A".repeat(43), `${token}A`, changed, "%".repeat(43)]) {
      await expect(hashOf(signIn, madeUp)).resolves.toBeNull();
    }
  });

  it("reads what the move sealed, and no hash that nobody sealed", async () => {
    const bcryptHash = await hash("correct horse", 4);
    const moved = sealPassword(signIn.secret, bcryptHash);
    await expect(isPassword(signIn, "correct horse", moved)).resolves.toBe(true);
    await expect(isPassword(signIn, "wrong horse", moved)).resolves.toBe(false);
    await expect(isPassword(signIn, "correct horse", bcryptHash)).resolves.toBe(false);
    const authenticator = sealAuthenticator(signIn.secret, "JBSWY3DP");
    await expect(decrypt(signIn, "factor", authenticator)).resolves.toBe("JBSWY3DP");
    const keyed = toHex(await keyedHash(signIn, "recovery-code", "ab"));
    expect(keyRecoveryCode(signIn.secret, "ab")).toBe(`keyed1:${keyed}`);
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
