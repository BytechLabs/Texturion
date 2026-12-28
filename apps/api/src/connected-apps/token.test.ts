import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  APP_TOKEN_HASHED_WITH,
  appTokenKeyring,
  hasAppTokenShape,
  mintAppToken,
  readAppToken,
  readAppTokenOfKind,
} from "./token";
import type { AppTokenKeyring, AppTokenKind } from "./token";

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const ring = (keys: Record<string, string>, active: string): AppTokenKeyring => {
  const made = appTokenKeyring({ APP_TOKEN_CHECK_KEYS: JSON.stringify(keys), APP_TOKEN_CHECK_ACTIVE_KEY: active });
  if (!made) throw new Error("no keyring");
  return made;
};

const keyring = ring({ "1": sample(1), "2": sample(2) }, "2");
const KINDS: AppTokenKind[] = ["access", "refresh", "app", "code", "client_secret"];

describe("a token we make", () => {
  it.each(KINDS)("of kind %s is read back as ours, with the hash the database keeps", async (kind) => {
    const minted = await mintAppToken(keyring, kind);
    const read = await readAppToken(keyring, minted.token);
    expect(read).toEqual({ ours: true, kind, hash: minted.hash, hashedWith: APP_TOKEN_HASHED_WITH });
    expect(minted.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("starts with what the plan promised, and is made with the number in use", async () => {
    expect((await mintAppToken(keyring, "access")).token).toMatch(/^loonext_at_2_/);
    expect((await mintAppToken(keyring, "refresh")).token).toMatch(/^loonext_rt_2_/);
    expect((await mintAppToken(keyring, "app")).token).toMatch(/^lnx_app_2_/);
    expect((await mintAppToken(keyring, "code")).token).toMatch(/^loonext_ac_2_/);
    expect((await mintAppToken(keyring, "client_secret")).token).toMatch(/^loonext_cs_2_/);
  });

  it("is letters and digits after its start, so a double click takes all of it", async () => {
    for (const kind of KINDS) {
      const { token } = await mintAppToken(keyring, kind);
      expect(token).toMatch(/^(lnx_app|loonext_[a-z]{2})_2_[A-Za-z0-9]{65}$/);
    }
  });

  it("is found by each of the three scanners that look for one committed by mistake", async () => {
    const root = new URL("../../../../", import.meta.url);
    const read = (path: string) => readFileSync(new URL(path, root), "utf8");
    const shape = "(lnx_app|loonext_(at|rt|ac|cs))_[0-9]{1,4}_[A-Za-z0-9]{65}";
    for (const scanner of [".gitleaks.toml", ".githooks/pre-commit", "scripts/check-local-secrets.mjs"]) {
      expect(read(scanner), `${scanner} looks for ${shape}`).toContain(shape);
    }
    for (const kind of KINDS) {
      const { token } = await mintAppToken(keyring, kind);
      // Alone, and glued to other text: the shape is long enough to need nothing before it.
      for (const written of [`TOKEN="${token}"`, `MY_${token}`, `prefix-${token}`, `x${token}`, `a%3D${token}`]) {
        expect(new RegExp(shape).test(written), `${kind} in ${written.slice(0, 12)}`).toBe(true);
      }
    }
  });

  it("is told from one of today's keys by its whole shape", async () => {
    const { token } = await mintAppToken(keyring, "app");
    expect(hasAppTokenShape(token, "app")).toBe(true);
    expect(hasAppTokenShape(token, "access")).toBe(false);
    expect(hasAppTokenShape((await mintAppToken(keyring, "access")).token, "app")).toBe(false);
    // What a key of today looks like, and one that happens to begin the same way.
    expect(hasAppTokenShape(`lnx_${"a".repeat(43)}`, "app")).toBe(false);
    expect(hasAppTokenShape(`lnx_app_2_${"a".repeat(37)}`, "app")).toBe(false);
    expect(hasAppTokenShape(`${token}a`, "app")).toBe(false);
    expect(hasAppTokenShape(` ${token}`, "app")).toBe(false);
    expect(hasAppTokenShape(undefined, "app")).toBe(false);
    // A kind that is not one of ours has no shape, whatever is presented.
    for (const kind of [undefined, "bot", "constructor", ""] as unknown as AppTokenKind[]) {
      expect(hasAppTokenShape("garbage", kind)).toBe(false);
      expect(hasAppTokenShape(token, kind)).toBe(false);
    }
    // Shape is not ownership: the same shape with another check is still not ours.
    const forged = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    expect(hasAppTokenShape(forged, "app")).toBe(true);
    await expect(readAppToken(keyring, forged)).resolves.toEqual({ ours: false });
  });

  it("is never the same twice", async () => {
    const tokens = await Promise.all(Array.from({ length: 50 }, () => mintAppToken(keyring, "access")));
    expect(new Set(tokens.map((minted) => minted.token)).size).toBe(50);
    expect(new Set(tokens.map((minted) => minted.hash)).size).toBe(50);
  });

  it("shows only its start", async () => {
    const minted = await mintAppToken(keyring, "app");
    expect(minted.token.startsWith(minted.shown)).toBe(true);
    expect(minted.shown).toMatch(/^lnx_app_2_[A-Za-z0-9]{6}$/);
    expect(minted.shown.length).toBeLessThanOrEqual(24);
    expect(minted.token.length - minted.shown.length).toBeGreaterThanOrEqual(59);
  });

  it("keeps working after the key in use moves on, while its number stays", async () => {
    const old = await mintAppToken(ring({ "1": sample(1), "2": sample(2) }, "1"), "app");
    expect((await readAppToken(keyring, old.token)).ours).toBe(true);
    const withoutOne = ring({ "2": sample(2) }, "2");
    await expect(readAppToken(withoutOne, old.token)).resolves.toEqual({ ours: false });
  });

  it("is of its own kind and no other", async () => {
    const minted = await mintAppToken(keyring, "refresh");
    expect((await readAppTokenOfKind(keyring, minted.token, "refresh")).ours).toBe(true);
    for (const kind of KINDS.filter((other) => other !== "refresh")) {
      await expect(readAppTokenOfKind(keyring, minted.token, kind)).resolves.toEqual({ ours: false });
    }
  });

  it("cannot be made of a kind nobody defined", async () => {
    await expect(mintAppToken(keyring, "admin" as AppTokenKind)).rejects.toThrow(/not a kind/);
    await expect(mintAppToken(keyring, "toString" as AppTokenKind)).rejects.toThrow(/not a kind/);
  });

  it("is made and read only with a keyring that passed its checks", async () => {
    const byHand: AppTokenKeyring = { active: "2", keys: { "2": sample(2) } };
    const { token } = await mintAppToken(keyring, "app");
    await expect(mintAppToken(byHand, "app")).rejects.toThrow(/did not come from/);
    await expect(readAppToken(byHand, token)).rejects.toThrow(/did not come from/);
    await expect(mintAppToken({ ...keyring }, "app")).rejects.toThrow(/did not come from/);
    expect(Object.isFrozen(keyring)).toBe(true);
    expect(() => {
      (keyring as { active: string }).active = "1";
    }).toThrow(TypeError);
  });
});

describe("a token we did not make", () => {
  it("is refused when any one character of ours is changed", async () => {
    const { token } = await mintAppToken(keyring, "access");
    for (let index = 0; index < token.length; index += 1) {
      const other = token[index] === "A" ? "B" : "A";
      const changed = token.slice(0, index) + other + token.slice(index + 1);
      await expect(readAppToken(keyring, changed), `character ${index}`).resolves.toEqual({ ours: false });
    }
  });

  it("is refused when it claims another kind or another number", async () => {
    const { token } = await mintAppToken(keyring, "access");
    await expect(readAppToken(keyring, token.replace("loonext_at_", "lnx_app_"))).resolves.toEqual({ ours: false });
    await expect(readAppToken(keyring, token.replace("loonext_at_", "loonext_rt_"))).resolves.toEqual({ ours: false });
    await expect(readAppToken(keyring, token.replace("_at_2_", "_at_1_"))).resolves.toEqual({ ours: false });
    await expect(readAppToken(keyring, token.replace("_at_2_", "_at_3_"))).resolves.toEqual({ ours: false });
  });

  it("is refused when the check was made with a value we do not hold", async () => {
    const theirs = await mintAppToken(ring({ "2": sample(9) }, "2"), "access");
    await expect(readAppToken(keyring, theirs.token)).resolves.toEqual({ ours: false });
  });

  it("is refused when it is ours with anything added, taken away or respelled", async () => {
    const { token } = await mintAppToken(keyring, "app");
    for (const presented of [
      ` ${token}`,
      `${token} `,
      `${token}\n`,
      `${token}=`,
      `${token}A`,
      token.slice(0, -1),
      token.toUpperCase(),
      token.replace("lnx_", "Lnx_"),
      token.replace("lnx_", "loonext_"),
      token.replace("_app_2_", "_app_02_"),
      token.replace("_app_2_", "_app_2__"),
      token.replace(/.$/, "-"),
      token.replace(/.$/, "_"),
      `Bearer ${token}`,
      `${token}${token}`,
      encodeURIComponent(`${token}/`),
    ]) {
      await expect(readAppToken(keyring, presented), JSON.stringify(presented)).resolves.toEqual({ ours: false });
    }
  });

  it("is refused, and nothing throws, whatever is sent", async () => {
    for (const presented of [
      "",
      "loonext_at_",
      "loonext_at_2_",
      "lnx_sampleoldstylekeyshownonce",
      `loonext_at_2_${"A".repeat(65)}`,
      `loonext_at_0_${"A".repeat(65)}`,
      `loonext_at_10000_${"A".repeat(65)}`,
      `loonext_xx_2_${"A".repeat(65)}`,
      `loonext_constructor_2_${"A".repeat(65)}`,
      `loonext_at___proto___${"A".repeat(65)}`,
      `loonext_at_2_${"é".repeat(65)}`,
      "A".repeat(100_000),
      undefined,
      null,
      0,
      {},
      [],
      ["loonext_at_2_"],
    ]) {
      await expect(readAppToken(keyring, presented)).resolves.toEqual({ ours: false });
    }
  });
});

/** The same 32 bytes with the spare bits of the last character set: another spelling of one value. */
const respelled = (value: string) => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  return value.slice(0, -1) + letters[letters.indexOf(value.at(-1) ?? "A") + 1];
};

describe("the keys of the check, from the settings", () => {
  const settings = (keys: unknown, active?: string) => ({
    APP_TOKEN_CHECK_KEYS: typeof keys === "string" ? keys : JSON.stringify(keys),
    APP_TOKEN_CHECK_ACTIVE_KEY: active,
  });

  it("are absent when neither setting is there", () => {
    expect(appTokenKeyring({})).toBeNull();
  });

  it("are read when both are there and sound", () => {
    const read = appTokenKeyring(settings({ "1": sample(1), "2": sample(2) }, "2"));
    expect(read).toEqual({ active: "2", keys: { "1": sample(1), "2": sample(2) } });
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read?.keys)).toBe(true);
  });

  it.each([
    ["one setting without the other", { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }) }, /go together/],
    ["the other without the one", { APP_TOKEN_CHECK_ACTIVE_KEY: "1" }, /go together/],
    ["something that is not JSON", settings("{", "1"), /JSON object/],
    ["a list", settings([sample(1)], "1"), /JSON object/],
    ["a number that is a word", settings({ v1: sample(1) }, "v1"), /numbered/],
    ["a number that starts at nothing", settings({ "0": sample(1) }, "0"), /numbered/],
    ["a value that is too short", settings({ "1": "short" }, "1"), /32 bytes/],
    ["a value that is no text", settings({ "1": 5 }, "1"), /32 bytes/],
    ["the same value under two numbers", settings({ "1": sample(1), "2": sample(1) }, "2"), /two numbers/],
    ["the same value under two numbers, spelled two ways", settings({ "1": sample(1), "2": respelled(sample(1)) }, "2"), /one way/],
    ["a value that is one byte over and over", settings({ "1": spelled(new Uint8Array(32)) }, "1"), /not a random value/],
    ["a value that is a few bytes over and over", settings({ "1": spelled(Uint8Array.from({ length: 32 }, (_, index) => index % 4)) }, "1"), /not a random value/],
    ["a value somebody typed", settings({ "1": spelled(new TextEncoder().encode("correct horse battery staple, 32")) }, "1"), /not a random value/],
    ["a value that is only letters and digits", settings({ "1": spelled(new TextEncoder().encode("0123456789abcdefghijklmnopqrstuv")) }, "1"), /not a random value/],
    ["a number named twice", settings(`{"1":"${sample(1)}","1":"${sample(2)}"}`, "1"), /twice/],
    ["a number in use that is not in the list", settings({ "1": sample(1) }, "2"), /absent/],
  ])("throw for %s", (_name, env, problem) => {
    expect(() => appTokenKeyring(env)).toThrow(problem);
  });
});
