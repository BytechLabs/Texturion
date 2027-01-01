/**
 * Signing in on our own server, through the same supabase-js the website uses.
 *
 * Runs where LOONEXT_E2E_SIGN_IN_DATABASE_URL lets the server into the database as
 * auth_server. Everything else about it is as in production.
 */
import { createHash, createHmac } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hash } from "bcryptjs";
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sealPassword } from "../../../scripts/amazon/seal-sign-ins.mjs";
import { getDb } from "../src/db";
import { getEnv } from "../src/env";
import { newPasskeyDevice } from "../src/test/passkey-device";
import type { Twist } from "../src/test/passkey-device";
import { startHarness } from "./harness";
import type { Harness, SentEmail } from "./harness";

const PASSWORD = "correct horse battery staple 9c1f";
const OTHER_PASSWORD = "an entirely different sentence 77ab";

let h: Harness;
let people = 0;

function newAddress(): string {
  people += 1;
  return `person${people}.${h.runId}@loonext.test`.toLowerCase();
}

/** A device of its own, with no session yet. */
function device(): SupabaseClient {
  return createClient(h.supabaseUrl, "publishable", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => h.fetch(new Request(input, init)) },
  });
}

const api = async (path: string, init?: RequestInit) =>
  h.fetch(new Request(`${h.supabaseUrl}/auth/v1${path}`, init));

const send = async (method: string, path: string, body: unknown, token?: string, from = "203.0.113.1") =>
  api(path, {
    method,
    headers: { "CF-Connecting-IP": from, ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });

const post = async (path: string, body: unknown, token?: string, from?: string) => send("POST", path, body, token, from);

const codeOf = async (answer: Response) => (await answer.json<{ error_code?: string }>()).error_code;

function emailsTo(address: string): SentEmail[] {
  return h.emails.filter(({ to }) => to.includes(address));
}

function codeSentTo(address: string): string {
  const code = /\b\d{8}\b/.exec(emailsTo(address).at(-1)?.text ?? "")?.[0];
  if (code === undefined) throw new Error(`no code was sent to ${address}`);
  return code;
}

function linkSentTo(address: string): URL {
  const link = /https?:\S+token_hash=\S+/.exec(emailsTo(address).at(-1)?.text ?? "")?.[0];
  if (link === undefined) throw new Error(`no link was sent to ${address}`);
  return new URL(link);
}

/** What POST /v1/company/ownership/confirm does with the code from the email. */
function proveByEmail(user: string, token: string): void {
  const one = `'${user}', '${String(decodeJwt(token).session_id)}'`;
  h.sql(`select public.api_prove_sign_in(${one}, public.api_issue_proof_code(${one}))`);
}

/** Signs up and confirms. */
async function newPerson(address = newAddress()) {
  const app = device();
  const made = await app.auth.signUp({ email: address, password: PASSWORD });
  expect(made.error).toBeNull();
  const confirmed = await app.auth.verifyOtp({ email: address, token: codeSentTo(address), type: "signup" });
  expect(confirmed.error).toBeNull();
  const { session, user } = confirmed.data;
  if (session === null || user === null) throw new Error("confirming opened no session");
  return { app, address, session, user };
}

async function signIn(address: string, password = PASSWORD) {
  const app = device();
  return { app, ...(await app.auth.signInWithPassword({ email: address, password })) };
}

/** What an authenticator app shows, now or some half minutes away. */
function codeFrom(secret: string, away = 0): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = Array.from(secret, (letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + away));
  const mac = createHmac("sha1", key).update(counter).digest();
  const number = mac.readUInt32BE(mac.at(-1)! & 0xF) & 0x7F_FF_FF_FF;
  return String(number % 1_000_000).padStart(6, "0");
}

/**
 * The code before the current one. The server takes it until the next half minute starts,
 * so with little of this one left it waits.
 */
async function lastCodeFrom(secret: string): Promise<string> {
  const left = 30_000 - (Date.now() % 30_000);
  // A timer may ring a little early, and would then still be in the half minute before.
  if (left < 3000) await new Promise((resolve) => { setTimeout(resolve, left + 100); });
  return codeFrom(secret, -1);
}

const forgetTries = () => h.sql("delete from sign_in.tries");
/** As if the last email had gone out a while ago. */
const waitForNextEmail = () => h.sql("update sign_in.codes set created_at = created_at - interval '2 minutes'");

describe.runIf(process.env.LOONEXT_E2E_SIGN_IN_DATABASE_URL)("signing in on our own server", () => {
  beforeAll(async () => {
    h = await startHarness();
    h.env.GOOGLE_SIGN_IN_CLIENT_ID = "our-client";
    h.env.GOOGLE_SIGN_IN_CLIENT_SECRET = "our-secret";
  });

  beforeEach(() => {
    forgetTries();
  });

  afterAll(async () => {
    h.sql(`delete from auth.users where email like '%${h.runId.toLowerCase()}%'`);
    await h.close();
  });

  describe("a new account", () => {
    it("opens once the emailed code is typed", async () => {
      const address = newAddress();
      const app = device();
      const made = await app.auth.signUp({
        email: ` ${address.toUpperCase()} `, password: PASSWORD, options: { data: { locale: "fr-CA" } },
      });
      expect(made.error).toBeNull();
      expect(made.data.session).toBeNull();
      expect(made.data.user).toMatchObject({ email: address, user_metadata: { locale: "fr-CA" } });
      expect(made.data.user?.identities).toHaveLength(1);
      expect(emailsTo(address)).toHaveLength(1);
      expect(emailsTo(address)[0].subject).toBe(`${codeSentTo(address)} est votre code Loonext`);
      // A mail program that opens links must not confirm it for whoever typed the address.
      expect(emailsTo(address)[0].text).not.toContain("token_hash");

      const early = await signIn(address);
      expect(early.error).toMatchObject({ code: "email_not_confirmed" });

      const wrong = await app.auth.verifyOtp({ email: address, token: "00000000", type: "signup" });
      expect(wrong.error).toMatchObject({ code: "otp_expired", status: 403 });

      const right = await app.auth.verifyOtp({ email: address, token: codeSentTo(address), type: "signup" });
      expect(right.error).toBeNull();
      expect(right.data.user).toMatchObject({ email: address, app_metadata: { provider: "email", providers: ["email"] } });
      expect(decodeJwt(right.data.session?.access_token ?? "")).toMatchObject({
        aud: "authenticated", role: "authenticated", aal: "aal1", email: address,
        amr: [{ method: "otp" }], session_id: expect.any(String) as string,
      });

      const again = await device().auth.verifyOtp({ email: address, token: codeSentTo(address), type: "signup" });
      expect(again.error).toMatchObject({ code: "otp_expired" });
      await expect(signIn(address)).resolves.toMatchObject({ error: null });
    });

    it("stops guesses at a code, and a stranger's don't use up the one who has it", async () => {
      const address = newAddress();
      const type = async (token: string, place: string) =>
        (await post("/verify", { type: "signup", email: address, token }, undefined, place)).status;
      const ask = async () => (await post("/resend", { type: "signup", email: address })).status;
      const wrongFrom = async (network: number) => {
        const answers: number[] = [];
        for (let guess = 0; guess < 7; guess += 1) answers.push(await type("00000000", `192.0.${network}.1`));
        return answers;
      };
      await device().auth.signUp({ email: address, password: PASSWORD });
      await expect(wrongFrom(1)).resolves.toEqual([403, 403, 403, 403, 403, 403, 429]);
      for (const network of [2, 3, 4]) await wrongFrom(network);
      await expect(type(codeSentTo(address), "198.51.100.7")).resolves.toBe(403);

      waitForNextEmail();
      await expect(ask()).resolves.toBe(200);
      await wrongFrom(5);
      await expect(type(codeSentTo(address), "198.51.100.7")).resolves.toBe(200);
      await expect(signIn(address)).resolves.toMatchObject({ error: null });
    });

    it.each(["within the minute", "a while later", "after the first code ran out"])(
      "counts neither password when two people sign up with one address, %s",
      async (when) => {
        const address = newAddress();
        await device().auth.signUp({ email: address, password: OTHER_PASSWORD });
        if (when !== "within the minute") waitForNextEmail();
        if (when === "after the first code ran out") h.sql("update sign_in.codes set expires_at = now() - interval '1 minute'");
        const owner = device();
        await owner.auth.signUp({ email: address, password: PASSWORD });
        const opened = await owner.auth.verifyOtp({ email: address, token: codeSentTo(address), type: "signup" });
        // This is how the apps know to set the password that was typed there.
        expect(opened.data.user).toMatchObject({ email: address, has_password: false });
        for (const password of [OTHER_PASSWORD, PASSWORD]) {
          expect((await signIn(address, password)).error).toMatchObject({ code: "invalid_credentials" });
        }
        expect((await owner.auth.updateUser({ password: PASSWORD })).error).toBeNull();
        await expect(signIn(address)).resolves.toMatchObject({ error: null });
      },
    );

    it("keeps the password when the same person signs up twice", async () => {
      const address = newAddress();
      await device().auth.signUp({ email: address, password: PASSWORD });
      await device().auth.signUp({ email: address, password: PASSWORD });
      waitForNextEmail();
      const { user } = await newPerson(address);
      expect(user).toMatchObject({ has_password: true });
      await expect(signIn(address)).resolves.toMatchObject({ error: null });
    });

    it("can ask for another code right away when the email didn't leave", async () => {
      const address = newAddress();
      const env = getEnv(h.env);
      const { SES_API_BASE: works } = env;
      env.SES_API_BASE = "http://127.0.0.1:9";
      const failed = await post("/signup", { email: address, password: PASSWORD });
      env.SES_API_BASE = works;
      expect(failed.status).toBe(503);
      await newPerson(address);
    });

    it("says an address has an account in the way the apps know, and writes to nobody", async () => {
      const { address } = await newPerson();
      const before = emailsTo(address).length;
      const second = await device().auth.signUp({ email: address, password: OTHER_PASSWORD });
      expect(second.data.user?.identities).toEqual([]);
      expect(emailsTo(address)).toHaveLength(before);
      await expect(signIn(address)).resolves.toMatchObject({ error: null });
    });

    it("refuses a short password, and a second email within the minute", async () => {
      const address = newAddress();
      const short = await device().auth.signUp({ email: address, password: "short" });
      expect(short.error).toMatchObject({ code: "weak_password", reasons: ["length"] });
      await device().auth.signUp({ email: address, password: PASSWORD });
      const soon = await device().auth.resend({ email: address, type: "signup" });
      expect(soon.error).toMatchObject({ status: 429, code: "over_email_send_rate_limit" });
    });
  });

  describe("a password", () => {
    it("answers the same for a wrong one and for no account", async () => {
      const { address } = await newPerson();
      const wrong = await post("/token?grant_type=password", { email: address, password: "not it at all" });
      const nobody = await post("/token?grant_type=password", { email: newAddress(), password: "not it at all" });
      expect(wrong.status).toBe(400);
      expect(nobody.status).toBe(400);
      await expect(wrong.json()).resolves.toEqual(await nobody.json());
    });

    it("stops guessing", async () => {
      const { address } = await newPerson();
      const answers: (string | undefined)[] = [];
      for (let guess = 0; guess < 11; guess += 1) {
        answers.push((await signIn(address, `guess number ${guess}`)).error?.code);
      }
      expect(new Set(answers.slice(0, 10))).toEqual(new Set(["invalid_credentials"]));
      expect(answers[10]).toBe("over_request_rate_limit");
    });

    it("can't be used up by strangers where its owner signed in before", async () => {
      const { address } = await newPerson();
      const from = async (place: string, password = PASSWORD) =>
        post("/token?grant_type=password", { email: address, password }, undefined, place);
      expect((await from("198.51.100.7")).status).toBe(200);
      for (let network = 0; network < 11; network += 1) {
        await Promise.all(Array.from({ length: 9 }, async (_, guess) => from(`192.0.${network}.1`, `guess ${guess}`)));
      }
      await from("192.0.99.1", "one more");
      expect((await from("192.0.100.1")).status).toBe(429);
      expect((await from("198.51.100.7")).status).toBe(200);
    });

    it("still works from before the move, once it is sealed", async () => {
      const { address, user } = await newPerson();
      const keep = (stored: string) => h.sql(`update auth.users set encrypted_password = '${stored}' where id = '${user.id}'`);
      const old = await hash(OTHER_PASSWORD, 4);
      keep(old);
      expect((await signIn(address, OTHER_PASSWORD)).error).toMatchObject({ code: "invalid_credentials" });
      keep(sealPassword(String(h.env.SIGN_IN_SECRET), old));
      await expect(signIn(address, OTHER_PASSWORD)).resolves.toMatchObject({ error: null });
      expect((await signIn(address)).error).toMatchObject({ code: "invalid_credentials" });
    });

    it("can be chosen again from an email, which ends every other session", async () => {
      const { app: laptop, address } = await newPerson();
      const phone = device();
      expect((await phone.auth.resetPasswordForEmail(address)).error).toBeNull();
      const link = linkSentTo(address);
      expect(link.pathname).toBe("/update-password");
      const opened = await phone.auth.verifyOtp({ token_hash: link.searchParams.get("token_hash") ?? "", type: "recovery" });
      expect(opened.error).toBeNull();

      const same = await phone.auth.updateUser({ password: PASSWORD });
      expect(same.error).toMatchObject({ code: "same_password", status: 422 });
      expect((await phone.auth.updateUser({ password: OTHER_PASSWORD })).error).toBeNull();
      expect(emailsTo(address).at(-1)?.subject).toBe("Your Loonext password was changed");
      expect((await phone.auth.getUser()).error).toBeNull();
      expect((await laptop.auth.getUser()).error).toMatchObject({ name: "AuthSessionMissingError" });
      expect((await signIn(address)).error).toMatchObject({ code: "invalid_credentials" });
      await expect(signIn(address, OTHER_PASSWORD)).resolves.toMatchObject({ error: null });
    });

    it("says nothing about who has an account when one is forgotten", async () => {
      const address = newAddress();
      const answer = await post("/recover", { email: address });
      expect(answer.status).toBe(200);
      await expect(answer.json()).resolves.toEqual({});
      expect(emailsTo(address)).toEqual([]);
    });

    it("can still be reset after a stranger typed wrong codes and named the address everywhere", async () => {
      const { address } = await newPerson();
      const { session } = await newPerson();
      for (let ask = 0; ask < 12; ask += 1) await send("PUT", "/user", { email: address }, session.access_token);
      expect((await device().auth.resetPasswordForEmail(address)).error).toBeNull();
      for (let guess = 0; guess < 6; guess += 1) {
        await post("/verify", { type: "recovery", email: address, token: "00000000" });
      }
      const token = linkSentTo(address).searchParams.get("token_hash") ?? "";
      expect((await device().auth.verifyOtp({ token_hash: token, type: "recovery" })).error).toBeNull();
    });

    it("can be reset where its owner signed in, however often strangers ask for it", async () => {
      const { address } = await newPerson();
      const ask = async (place: string) => (await post("/recover", { email: address }, undefined, place)).status;
      expect((await post("/token?grant_type=password", { email: address, password: PASSWORD }, undefined, "198.51.100.7")).status).toBe(200);
      const strangers: number[] = [];
      for (let network = 0; network < 4; network += 1) {
        for (let time = 0; time < 10; time += 1) strangers.push(await ask(`192.0.${network}.1`));
      }
      // Thirty an hour, and the sign-up was the first.
      expect(strangers.filter((status) => status === 429)).toHaveLength(11);
      await expect(ask("198.51.100.7")).resolves.toBe(200);
    });

    it("takes a code by email from whoever signed in with the old one", async () => {
      const { address, user } = await newPerson();
      const { app } = await signIn(address);
      expect((await app.auth.updateUser({ password: OTHER_PASSWORD })).error).toMatchObject({ code: "reauthentication_needed" });
      expect((await app.auth.reauthenticate()).error).toBeNull();
      const wrong = await app.auth.updateUser({ password: OTHER_PASSWORD, nonce: "00000000" });
      expect(wrong.error).toMatchObject({ code: "reauthentication_not_valid" });
      expect((await app.auth.updateUser({ password: OTHER_PASSWORD, nonce: codeSentTo(address) })).error).toBeNull();

      const { app: phone, data } = await signIn(address, OTHER_PASSWORD);
      proveByEmail(user.id, data.session?.access_token ?? "");
      expect((await phone.auth.updateUser({ password: PASSWORD })).error).toBeNull();
    });
  });

  describe("staying signed in", () => {
    const refresh = async (token: string) => post("/token?grant_type=refresh_token", { refresh_token: token });
    const tokenOf = async (answer: Response) => (await answer.json<{ refresh_token: string }>()).refresh_token;

    it("takes the newest token, and the one before it in case an answer was lost", async () => {
      const { session } = await newPerson();
      const first = session.refresh_token;
      const second = await tokenOf(await refresh(first));
      expect(second).not.toBe(first);
      await expect(tokenOf(await refresh(first))).resolves.toBe(second);
      const third = await tokenOf(await refresh(second));
      expect(third).not.toBe(second);
    });

    it("ends the session when an old copy turns up", async () => {
      const { app, session } = await newPerson();
      const first = session.refresh_token;
      const third = await tokenOf(await refresh(await tokenOf(await refresh(first))));
      h.sql(`update auth.sessions set refreshed_at = refreshed_at - interval '1 minute' where user_id = '${session.user.id}'`);
      const copied = await refresh(first);
      expect(copied.status).toBe(400);
      await expect(copied.json()).resolves.toMatchObject({ error_code: "refresh_token_already_used" });
      await expect((await refresh(third)).json()).resolves.toMatchObject({ error_code: "refresh_token_not_found" });
      expect((await app.auth.getUser()).error).toMatchObject({ name: "AuthSessionMissingError" });
    });

    it("takes no token it didn't make", async () => {
      const { session } = await newPerson();
      const [id] = Buffer.from(session.refresh_token, "base64url").toString().split(".");
      const forged = Buffer.from(`${id}.0.${"A".repeat(43)}`).toString("base64url");
      for (const token of ["", "nonsense", forged, `${session.refresh_token}x`]) {
        expect((await refresh(token)).status).toBe(400);
      }
    });

    it("ends after a month without use", async () => {
      const { session } = await newPerson();
      h.sql(`update auth.sessions set created_at = created_at - interval '31 days' where user_id = '${session.user.id}'`);
      await expect((await refresh(session.refresh_token)).json()).resolves.toMatchObject({ error_code: "session_expired" });
    });

    it("signs out here, elsewhere or everywhere", async () => {
      const { app: one, address } = await newPerson();
      const { app: two } = await signIn(address);
      const { app: three } = await signIn(address);
      await two.auth.signOut({ scope: "others" });
      expect((await one.auth.getUser()).error).not.toBeNull();
      expect((await two.auth.getUser()).error).toBeNull();
      const { app: four } = await signIn(address);
      await two.auth.signOut({ scope: "local" });
      expect((await four.auth.getUser()).error).toBeNull();
      await four.auth.signOut();
      expect((await three.auth.getUser()).error).not.toBeNull();
    });
  });

  describe("a second factor", () => {
    async function withAuthenticator() {
      const person = await newPerson();
      const { data } = await person.app.auth.mfa.enroll({ factorType: "totp", friendlyName: "Phone" });
      if (data?.type !== "totp") throw new Error("no authenticator was set up");
      const proved = await person.app.auth.mfa.challengeAndVerify({ factorId: data.id, code: await lastCodeFrom(data.totp.secret) });
      expect(proved.error).toBeNull();
      return { ...person, factorId: data.id, secret: data.totp.secret, uri: data.totp.uri, qr: data.totp.qr_code };
    }

    it("is asked for after the password", async () => {
      const { app, address, factorId, secret, uri, qr } = await withAuthenticator();
      expect(uri).toContain(`secret=${secret}`);
      expect(qr).toContain("<svg");
      expect(h.sql(`select secret from auth.mfa_factors where id = '${factorId}'`)).toMatch(/^sealed1:/);
      expect((await app.auth.mfa.getAuthenticatorAssuranceLevel()).data).toMatchObject({ currentLevel: "aal2" });

      const { app: phone } = await signIn(address);
      expect((await phone.auth.mfa.getAuthenticatorAssuranceLevel()).data).toMatchObject({ currentLevel: "aal1", nextLevel: "aal2" });
      expect((await phone.auth.updateUser({ password: OTHER_PASSWORD })).error).toMatchObject({ code: "insufficient_aal" });
      expect((await phone.auth.updateUser({ email: newAddress() })).error).toMatchObject({ code: "insufficient_aal" });
      expect((await phone.auth.mfa.enroll({ factorType: "totp" })).error).toMatchObject({ code: "insufficient_aal" });
      expect((await phone.auth.mfa.unenroll({ factorId })).error).toMatchObject({ code: "insufficient_aal" });

      const wrong = await phone.auth.mfa.challengeAndVerify({ factorId, code: codeFrom(secret, 100) });
      expect(wrong.error).toMatchObject({ code: "mfa_verification_failed" });
      expect((await phone.auth.mfa.challengeAndVerify({ factorId, code: codeFrom(secret) })).error).toBeNull();
      expect((await phone.auth.mfa.getAuthenticatorAssuranceLevel()).data).toMatchObject({ currentLevel: "aal2" });
      const { data } = await phone.auth.refreshSession();
      expect(decodeJwt(data.session?.access_token ?? "").aal).toBe("aal2");
    });

    it("is added and taken away only with proof of who is asking", async () => {
      const { address, user } = await newPerson();
      const { app: phone, data } = await signIn(address);
      const token = data.session?.access_token ?? "";
      const enroll = async () => phone.auth.mfa.enroll({ factorType: "totp", friendlyName: "Phone" });

      const refused = await post("/factors", { factor_type: "totp" }, token);
      expect(refused.status).toBe(403);
      await expect(refused.json()).resolves.toMatchObject({
        error_code: "confirmation_code_required",
        msg: expect.stringContaining("make sure it’s you"),
      });
      proveByEmail(user.id, token);
      const added = await enroll();
      if (added.data?.type !== "totp") throw new Error("no authenticator was set up");
      const { id: factorId, totp } = added.data;
      expect((await phone.auth.mfa.challengeAndVerify({ factorId, code: await lastCodeFrom(totp.secret) })).error).toBeNull();

      expect((await phone.auth.mfa.unenroll({ factorId })).error).toMatchObject({ code: "confirmation_code_required" });
      proveByEmail(user.id, token);
      expect((await phone.auth.mfa.unenroll({ factorId })).error).toBeNull();
      expect((await phone.auth.mfa.listFactors()).data?.all).toEqual([]);
      expect((await enroll()).error).toMatchObject({ code: "confirmation_code_required" });
      await vi.waitFor(() => expect(emailsTo(address).at(-1)?.subject).toBe("A second step was removed from your sign-in"));
    });

    it("takes each code once", async () => {
      const { address, factorId, secret } = await withAuthenticator();
      const { app: phone } = await signIn(address);
      const code = codeFrom(secret);
      expect((await phone.auth.mfa.challengeAndVerify({ factorId, code })).error).toBeNull();
      const { app: thief } = await signIn(address);
      expect((await thief.auth.mfa.challengeAndVerify({ factorId, code })).error).toMatchObject({ code: "mfa_verification_failed" });
    });

    it("leaves no use for the tokens from before it", async () => {
      const { address, factorId, secret } = await withAuthenticator();
      const { app: phone, data } = await signIn(address);
      await phone.auth.mfa.challengeAndVerify({ factorId, code: codeFrom(secret) });
      const old = data.session?.access_token;
      const refreshed = await post("/token?grant_type=refresh_token", { refresh_token: data.session?.refresh_token });
      await expect(codeOf(refreshed)).resolves.toBe("refresh_token_not_found");
      for (const change of [{ password: OTHER_PASSWORD }, { email: newAddress() }]) {
        await expect(codeOf(await send("PUT", "/user", change, old))).resolves.toBe("insufficient_aal");
      }
      await expect(codeOf(await post("/factors", { factor_type: "totp" }, old))).resolves.toBe("insufficient_aal");
      const removed = await api(`/factors/${factorId}`, { method: "DELETE", headers: { Authorization: `Bearer ${old}` } });
      await expect(codeOf(removed)).resolves.toBe("insufficient_aal");
      expect((await phone.auth.getUser()).error).toBeNull();
    });

    it("sends nobody else away without it", async () => {
      const { app: owner, address } = await withAuthenticator();
      const { app: thief, data } = await signIn(address);
      await expect(codeOf(await post("/logout?scope=others", {}, data.session?.access_token))).resolves.toBe("insufficient_aal");
      await thief.auth.signOut();
      expect((await thief.auth.getUser()).error).not.toBeNull();
      expect((await owner.auth.getUser()).error).toBeNull();
    });

    it("can't be used up by somebody who knows the password, and its owner hears of it", async () => {
      const { session, address, factorId, secret } = await withAuthenticator();
      const prove = async (token: string, from: string, code: string) => {
        const { id } = await (await post(`/factors/${factorId}/challenge`, {}, token, from)).json<{ id: string }>();
        return post(`/factors/${factorId}/verify`, { challenge_id: id, code }, token, from);
      };
      // Where the owner proved it before.
      expect((await prove(session.access_token, "198.51.100.7", codeFrom(secret))).status).toBe(200);
      const { data } = await signIn(address);
      const stolen = data.session?.access_token ?? "";
      let refused = 0;
      for (let network = 0; network < 6; network += 1) {
        for (let guess = 0; guess < 9; guess += 1) {
          if ((await prove(stolen, `192.0.${network}.1`, "000000")).status === 429) refused += 1;
        }
      }
      // Fifty a day from places nobody proved it at. The owner's first two were such places.
      expect(refused).toBe(6);
      expect(emailsTo(address).map(({ subject }) => subject))
        .toContain("Somebody is trying to get into your Loonext account");
      const home = await prove(session.access_token, "198.51.100.7", codeFrom(secret, 1));
      expect(home.status).toBe(200);
      const { access_token: proved } = await home.json<{ access_token: string }>();
      // An authenticator this new needs the emailed code beside it.
      proveByEmail(decodeJwt(proved).sub ?? "", proved);
      // Once the password is a new one, the owner is let in from anywhere again.
      expect((await send("PUT", "/user", { password: OTHER_PASSWORD }, proved)).status).toBe(200);
      h.sql("delete from sign_in.used_steps");
      const next = await signIn(address, OTHER_PASSWORD);
      expect(next.error).toBeNull();
      expect((await prove(next.data.session?.access_token ?? "", "203.0.113.5", codeFrom(secret))).status).toBe(200);
    });

    it("can't be proved for somebody else", async () => {
      const owner = await withAuthenticator();
      const stranger = await newPerson();
      const challenged = await stranger.app.auth.mfa.challenge({ factorId: owner.factorId });
      expect(challenged.error).toMatchObject({ code: "mfa_factor_not_found" });
      expect((await stranger.app.auth.mfa.unenroll({ factorId: owner.factorId })).error).toMatchObject({ code: "mfa_factor_not_found" });
    });

    it("can be taken off by the server", async () => {
      const other = await withAuthenticator();
      const { admin } = getDb(getEnv(h.env)).auth;
      const listed = await admin.mfa.listFactors({ userId: other.user.id });
      expect(listed.data?.factors).toMatchObject([{ id: other.factorId, status: "verified", factor_type: "totp" }]);
      expect((await admin.mfa.deleteFactor({ userId: other.user.id, id: other.factorId })).error).toBeNull();
      const { data } = await other.app.auth.refreshSession();
      expect(decodeJwt(data.session?.access_token ?? "").aal).toBe("aal1");
    });
  });

  describe("a passkey", () => {
    type Device = ReturnType<typeof newPasskeyDevice>;
    type Tokens = { access_token: string; refresh_token: string };

    /** What the server asks a phone for, to make a passkey or to use one. */
    async function asked(token: string, factorId: string) {
      const answer = await post(`/factors/${factorId}/challenge`, { webauthn: { rpId: "elsewhere.test" } }, token);
      const body = await answer.json<{
        id: string;
        webauthn: { type: string; credential_options: { publicKey: Parameters<Device["create"]>[0] } };
      }>();
      return { challenge: body.id, type: body.webauthn.type, options: body.webauthn.credential_options.publicKey };
    }

    async function added(token: string, name = "Phone", key = newPasskeyDevice()) {
      const { id: factorId } = await (await post("/factors", { factor_type: "webauthn", friendly_name: name }, token))
        .json<{ id: string }>();
      const { challenge, type, options } = await asked(token, factorId);
      expect(type).toBe("create");
      const verified = await post(`/factors/${factorId}/verify`, { challenge_id: challenge, webauthn: key.create(options) }, token);
      return { key, factorId, verified };
    }

    async function withPasskey() {
      const person = await newPerson();
      const { key, factorId, verified } = await added(person.session.access_token);
      expect(verified.status).toBe(200);
      const tokens = await verified.json<Tokens>();
      // A new passkey can't vouch for the next change by itself.
      proveByEmail(decodeJwt(tokens.access_token).sub ?? "", tokens.access_token);
      return { ...person, key, factorId, tokens };
    }

    async function used(token: string, factorId: string, key: Device, twist?: Twist) {
      const { challenge, type, options } = await asked(token, factorId);
      expect(type).toBe("request");
      const answer = { challenge_id: challenge, webauthn: key.answer(options, twist) };
      return { answer, verified: await post(`/factors/${factorId}/verify`, answer, token) };
    }

    const halfIn = async (address: string) => (await signIn(address)).data.session?.access_token ?? "";

    it("is made once and then asked for after the password", async () => {
      const { address, key, factorId, tokens } = await withPasskey();
      expect(decodeJwt(tokens.access_token)).toMatchObject({ aal: "aal2" });
      const token = await halfIn(address);
      expect(decodeJwt(token)).toMatchObject({ aal: "aal1" });
      await expect(codeOf(await post("/factors", { factor_type: "webauthn" }, token))).resolves.toBe("insufficient_aal");

      const { verified } = await used(token, factorId, key);
      const proved = decodeJwt((await verified.json<Tokens>()).access_token);
      expect(proved).toMatchObject({ aal: "aal2" });
      expect((proved.amr as { method: string }[]).map(({ method }) => method)).toContain("mfa/webauthn");
      // Making it a second time isn't an answer.
      const again = await asked(tokens.access_token, factorId);
      const made = { challenge_id: again.challenge, webauthn: newPasskeyDevice().create(again.options) };
      await expect(codeOf(await post(`/factors/${factorId}/verify`, made, tokens.access_token))).resolves.toBe("mfa_verification_failed");
    });

    it("can't be finished with a token from before the second step", async () => {
      const { address, key, factorId } = await withPasskey();
      const old = await halfIn(address);
      const { access_token: token } = await (await used(old, factorId, key)).verified.json<Tokens>();
      proveByEmail(decodeJwt(token).sub ?? "", token);
      const { id } = await (await post("/factors", { factor_type: "webauthn", friendly_name: "Laptop" }, token)).json<{ id: string }>();
      const { challenge, options } = await asked(old, id);
      const made = { challenge_id: challenge, webauthn: newPasskeyDevice().create(options) };
      await expect(codeOf(await post(`/factors/${id}/verify`, made, old))).resolves.toBe("insufficient_aal");
      expect((await post(`/factors/${id}/verify`, made, token)).status).toBe(200);
    });

    it("takes each answer once, and only in the session that was asked", async () => {
      const { address, key, factorId } = await withPasskey();
      const [mine, thiefs] = [await halfIn(address), await halfIn(address)];
      const { challenge, options } = await asked(mine, factorId);
      const answer = { challenge_id: challenge, webauthn: key.answer(options) };
      const verify = async (token: string) => post(`/factors/${factorId}/verify`, answer, token);
      await expect(codeOf(await verify(thiefs))).resolves.toBe("mfa_challenge_expired");
      const { access_token: token } = await (await verify(mine)).json<Tokens>();
      await expect(codeOf(await verify(token))).resolves.toBe("mfa_challenge_expired");
    });

    it("counts for nothing when the answer is wrong", async () => {
      const { address, key, factorId } = await withPasskey();
      const token = await halfIn(address);
      for (const twist of [{ origin: "https://evil.test" }, { isUnlocked: false }]) {
        await expect(codeOf((await used(token, factorId, key, twist)).verified)).resolves.toBe("mfa_verification_failed");
      }
      await expect(codeOf((await used(token, factorId, newPasskeyDevice())).verified)).resolves.toBe("mfa_verification_failed");
      const { challenge } = await asked(token, factorId);
      await expect(codeOf(await post(`/factors/${factorId}/verify`, { challenge_id: challenge, code: "123456" }, token)))
        .resolves.toBe("mfa_factor_not_found");
      expect(decodeJwt(token)).toMatchObject({ aal: "aal1" });
    });

    it("can be one of several, and whichever is at hand works", async () => {
      const { address, key, factorId, tokens } = await withPasskey();
      const laptop = await added(tokens.access_token, "Laptop");
      expect(laptop.verified.status).toBe(200);
      // Asked about the first, answered by the second.
      const { options } = await asked(await halfIn(address), factorId);
      expect(options.allowCredentials?.map(({ id }) => id)).toEqual([key.id, laptop.key.id]);
      expect((await used(await halfIn(address), factorId, laptop.key)).verified.status).toBe(200);
    });

    it("belongs to one person", async () => {
      const { key, factorId } = await withPasskey();
      const stranger = await newPerson();
      const { verified } = await added(stranger.session.access_token, "Phone", key);
      await expect(codeOf(verified)).resolves.toBe("mfa_verification_failed");
      await expect(codeOf(await post(`/factors/${factorId}/challenge`, {}, stranger.session.access_token)))
        .resolves.toBe("mfa_factor_not_found");
      expect(h.sql(`select count(*) from sign_in.passkeys where credential_id = '${key.id}'`).trim()).toBe("1");
    });

    it("stands beside an authenticator app, and what one proved goes with it", async () => {
      const { address, key, factorId, tokens } = await withPasskey();
      const set = await (await post("/factors", { factor_type: "totp", friendly_name: "App" }, tokens.access_token))
        .json<{ id: string; totp: { secret: string } }>();
      const { id } = await (await post(`/factors/${set.id}/challenge`, {}, tokens.access_token)).json<{ id: string }>();
      const both = await post(`/factors/${set.id}/verify`, { challenge_id: id, code: codeFrom(set.totp.secret) }, tokens.access_token);
      const { access_token: token, refresh_token } = await both.json<Tokens>();
      expect((await used(await halfIn(address), factorId, key)).verified.status).toBe(200);

      const remove = async () => api(`/factors/${factorId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      // What proved it's them before the app was added no longer counts.
      await expect(codeOf(await remove())).resolves.toBe("confirmation_code_required");
      proveByEmail(decodeJwt(token).sub ?? "", token);
      expect((await remove()).status).toBe(200);
      const next = decodeJwt((await (await post("/token?grant_type=refresh_token", { refresh_token })).json<Tokens>()).access_token);
      expect(next).toMatchObject({ aal: "aal2" });
      expect((next.amr as { method: string }[]).map(({ method }) => method).toSorted()).toEqual(["otp", "totp"]);
    });
  });

  describe("a new address", () => {
    it("needs a yes from both", async () => {
      const { app, address } = await newPerson();
      const next = newAddress();
      const asked = await app.auth.updateUser({ email: next });
      expect(asked.error).toBeNull();
      expect(asked.data.user).toMatchObject({ email: address, new_email: next });

      const open = async (link: URL) => h.fetch(new Request(link));
      const press = async (link: URL) =>
        api("/verify/email-change", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token_hash: link.searchParams.get("token_hash") ?? "" }).toString(),
        });

      const [old, fresh] = [linkSentTo(address), linkSentTo(next)];
      // Opening a link, which mail programs do too, changes nothing.
      await expect((await open(old)).text()).resolves.toContain(next);
      expect((await open(fresh)).status).toBe(200);
      expect((await app.auth.getUser()).data.user?.email).toBe(address);

      await expect((await press(fresh)).text()).resolves.toContain("Not changed yet");
      // The same link again says the same, however it is opened.
      await expect((await open(fresh)).text()).resolves.toContain("Not changed yet");
      await expect((await press(fresh)).text()).resolves.toContain("Not changed yet");
      expect((await app.auth.getUser()).data.user?.email).toBe(address);
      await expect((await press(old)).text()).resolves.toContain("Your email is changed");
      expect((await app.auth.getUser()).data.user?.email).toBe(next);
      for (const link of [old, fresh]) {
        // oxlint-disable-next-line no-await-in-loop -- one after the other
        await expect((await open(link)).text()).resolves.toContain("Your email is changed");
      }
      await expect((await press(old)).text()).resolves.toContain("Your email is changed");

      expect((await signIn(address)).error).toMatchObject({ code: "invalid_credentials" });
      await expect(signIn(next)).resolves.toMatchObject({ error: null });
    });

    it("has links that end when it is called off", async () => {
      const { app, address } = await newPerson();
      const next = newAddress();
      await app.auth.updateUser({ email: next });
      const link = linkSentTo(next);
      expect((await app.auth.updateUser({ password: OTHER_PASSWORD })).error).toBeNull();
      expect((await h.fetch(new Request(link))).status).toBe(410);
      expect((await app.auth.getUser()).data.user?.email).toBe(address);
    });

    it("says so in French, and shows a strange address as text", async () => {
      const { app, address } = await newPerson();
      await app.auth.updateUser({ email: `o'neil.${newAddress()}` });
      const page = await h.fetch(new Request(linkSentTo(address), { headers: { "Accept-Language": "fr-CA,fr;q=0.9" } }));
      expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
      const text = await page.text();
      expect(text).toContain("Changer votre adresse courriel?");
      expect(text).toContain("o&#39;neil.");
    });

    it("can't be somebody else's", async () => {
      const { address } = await newPerson();
      const { app } = await newPerson();
      expect((await app.auth.updateUser({ email: address })).error).toMatchObject({ code: "email_exists" });
    });
  });

  describe("Google", () => {
    const VERIFIER = "v".repeat(60);
    const challenge = createHash("sha256").update(VERIFIER).digest("base64url");
    let googleKey: CryptoKey;
    let nonce = "";
    /** What Google says about whoever signs in next. */
    let claims: Record<string, unknown> = {};

    beforeAll(async () => {
      const pair = await generateKeyPair("RS256");
      googleKey = pair.privateKey;
      const certificate = { ...(await exportJWK(pair.publicKey)), kid: "google-1", alg: "RS256", use: "sig" };
      // Google has no address of ours to point at, so only its two answers are stood in for.
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const { host, pathname } = new URL(input instanceof Request ? input.url : input);
        if (host === "www.googleapis.com") return Response.json({ keys: [certificate] });
        if (host !== "oauth2.googleapis.com") return real(input, init);
        const sent = new URLSearchParams(await new Response(init?.body).text());
        if (pathname !== "/token" || sent.get("client_secret") !== "our-secret") return new Response("", { status: 400 });
        const token = new SignJWT({ nonce, email_verified: true, ...claims })
          .setProtectedHeader({ alg: "RS256", kid: "google-1" })
          .setIssuer("https://accounts.google.com").setAudience("our-client")
          .setIssuedAt().setExpirationTime("1h");
        return Response.json({ id_token: await token.sign(googleKey) });
      });
    });

    afterAll(() => {
      vi.unstubAllGlobals();
    });

    async function leave(redirect = `${String(h.env.APP_ORIGIN)}/auth/callback`) {
      const query = new URLSearchParams({
        provider: "google", redirect_to: redirect, code_challenge: challenge, code_challenge_method: "s256",
      });
      const left = new URL((await api(`/authorize?${query.toString()}`)).headers.get("Location") ?? "");
      nonce = left.searchParams.get("nonce") ?? "";
      return left;
    }

    const comeBack = async (state: string | null, more = "code=from-google") =>
      new URL((await api(`/callback?state=${state}&${more}`)).headers.get("Location") ?? "");

    /** There and back, up to the code the app collects its session with. */
    async function trip(who: Record<string, unknown>, redirect?: string): Promise<URL> {
      claims = who;
      return comeBack((await leave(redirect)).searchParams.get("state"));
    }

    const collect = async (code: string | null, verifier = VERIFIER) =>
      post("/token?grant_type=pkce", { auth_code: code, code_verifier: verifier });

    it("goes to Google and comes back signed in", async () => {
      const left = await leave();
      expect(left.origin).toBe("https://accounts.google.com");
      expect(left.searchParams.get("redirect_uri")).toBe(`${h.supabaseUrl}/auth/v1/callback`);
      const address = newAddress();
      const back = await trip({ sub: `g-${address}`, email: address, name: "Ann Lee" });
      expect(back.origin + back.pathname).toBe(`${String(h.env.APP_ORIGIN)}/auth/callback`);
      const code = back.searchParams.get("code");
      const collected = await collect(code);
      expect(collected.status).toBe(200);
      await expect(collected.json()).resolves.toMatchObject({
        user: { email: address, app_metadata: { providers: ["google"] }, user_metadata: { full_name: "Ann Lee" } },
      });
      expect((await collect(code)).status).toBe(404);
    });

    it("goes back into a phone app, and nowhere that isn't ours", async () => {
      const address = newAddress();
      const phone = await trip({ sub: `g-${address}`, email: address }, "com.loonext.ios://auth-callback");
      expect(phone.href).toMatch(/^com\.loonext\.ios:\/\/auth-callback\?code=/);
      for (const elsewhere of ["https://evil.example", "https://app.loonext.com.evil.example", "com.evil://auth-callback", "data:text/html,hi", `${String(h.env.APP_ORIGIN)}/for-you`]) {
        const back = await trip({ sub: `g-${address}`, email: address }, elsewhere);
        expect(back.origin + back.pathname).toBe(`${String(h.env.APP_ORIGIN)}/auth/callback`);
      }
    });

    it("gives the session only to the app that set out", async () => {
      const address = newAddress();
      const back = await trip({ sub: `g-${address}`, email: address });
      const code = back.searchParams.get("code");
      const thief = await collect(code, "t".repeat(60));
      await expect(thief.json()).resolves.toMatchObject({ error_code: "bad_code_verifier" });
      expect((await collect(code)).status).toBe(404);
    });

    it("joins the account that has the address, with its password still working", async () => {
      const { address, user } = await newPerson();
      const back = await trip({ sub: `g-${address}`, email: address });
      const collected = await (await collect(back.searchParams.get("code"))).json<{ user: { id: string } }>();
      expect(collected.user).toMatchObject({ id: user.id, app_metadata: { providers: ["email", "google"] } });
      await expect(signIn(address)).resolves.toMatchObject({ error: null });

      // Its owner hears of it, once.
      const told = () => emailsTo(address).filter(({ subject }) => subject === "Google can now open your Loonext account");
      await vi.waitFor(() => { expect(told()).toHaveLength(1); });
      await trip({ sub: `g-${address}`, email: address });
      expect(told()).toHaveLength(1);
    });

    it("throws out what a stranger set up for an address they never proved", async () => {
      const address = newAddress();
      await device().auth.signUp({ email: address, password: OTHER_PASSWORD, options: { data: { full_name: "Mallory" } } });
      const planted = codeSentTo(address);
      const back = await trip({ sub: `g-${address}`, email: address, name: "Ann Lee" });
      const collected = await (await collect(back.searchParams.get("code"))).json();
      expect(collected).toMatchObject({ user: { user_metadata: { full_name: "Ann Lee" }, app_metadata: { providers: ["google"] } } });
      expect((await signIn(address, OTHER_PASSWORD)).error).toMatchObject({ code: "invalid_credentials" });
      const late = await device().auth.verifyOtp({ email: address, token: planted, type: "signup" });
      expect(late.error).toMatchObject({ code: "otp_expired" });
    });

    it("refuses an address Google hasn't checked, a token for somebody else and a used state", async () => {
      const address = newAddress();
      const unchecked = await trip({ sub: "g-1", email: address, email_verified: false });
      expect(unchecked.searchParams.get("error_code")).toBe("provider_email_needs_verification");

      const replayed = await trip({ sub: "g-1", email: address, nonce: "from another trip" });
      expect(replayed.searchParams.get("error_code")).toBe("bad_jwt");

      claims = { sub: `g-${address}`, email: address };
      const state = (await leave()).searchParams.get("state");
      expect((await comeBack(state)).searchParams.has("code")).toBe(true);
      for (const used of [state, "made-up"]) {
        expect((await comeBack(used)).href).toBe(`${String(h.env.APP_ORIGIN)}/login?error=oauth`);
      }
    });

    it("doesn't open an account that was closed on the way", async () => {
      const { address, user } = await newPerson();
      const back = await trip({ sub: `g-${address}`, email: address });
      await getDb(getEnv(h.env)).auth.admin.updateUserById(user.id, {
        email: `gone.${h.runId}@loonext.test`, ban_duration: "876000h", user_metadata: {},
      });
      expect((await collect(back.searchParams.get("code"))).status).toBe(404);
    });

    it("says so when somebody changes their mind", async () => {
      const state = (await leave()).searchParams.get("state");
      const back = await comeBack(state, "error=access_denied");
      expect(back.searchParams.get("error")).toBe("access_denied");
    });
  });

  describe("Apple, from the iPhone app", () => {
    let appleKey: CryptoKey;
    let attempts = 0;

    beforeAll(async () => {
      const pair = await generateKeyPair("RS256");
      appleKey = pair.privateKey;
      const certificate = { ...(await exportJWK(pair.publicKey)), kid: "apple-1", alg: "RS256", use: "sig" };
      // Apple has no address of ours to point at, so only its keys are stood in for.
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const { host } = new URL(input instanceof Request ? input.url : input);
        if (host !== "appleid.apple.com") return real(input, init);
        return Response.json({ keys: [certificate] });
      });
    });

    afterAll(() => {
      vi.unstubAllGlobals();
    });

    /** What the app made up for one sign-in. Apple sees only its hash. */
    function newNonce(): string {
      attempts += 1;
      return `nonce-${attempts}`.padEnd(43, "x");
    }

    const hashed = (nonce: string) => createHash("sha256").update(nonce).digest("hex");

    async function tokenFrom(claims: Record<string, unknown>, nonce: string, key: CryptoKey = appleKey): Promise<string> {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({
        iss: "https://appleid.apple.com", aud: "com.loonext.ios", iat: now, exp: now + 86_400,
        nonce: hashed(nonce), nonce_supported: true, email_verified: true, ...claims,
      }).setProtectedHeader({ alg: "RS256", kid: "apple-1" }).sign(key);
    }

    const bring = async (idToken: string, nonce: string, provider = "apple") =>
      post("/token?grant_type=id_token", { provider, id_token: idToken, nonce });

    async function arrive(claims: Record<string, unknown>): Promise<Response> {
      const nonce = newNonce();
      return bring(await tokenFrom(claims, nonce), nonce);
    }

    const userOf = async (answer: Response) => (await answer.json<{ user: { id: string; email: string } }>()).user;

    it("signs a new person in, and the same person after that", async () => {
      const address = newAddress();
      const first = await arrive({ sub: `a-${address}`, email: address.toUpperCase(), email_verified: "true" });
      expect(first.status).toBe(200);
      const { access_token: token, refresh_token: next, user } = await first.json<{
        access_token: string; refresh_token: string; user: { id: string };
      }>();
      expect(user).toMatchObject({ email: address, app_metadata: { provider: "apple", providers: ["apple"] } });
      expect(decodeJwt(token)).toMatchObject({ aal: "aal1", amr: [{ method: "oauth" }] });
      expect((await post("/token?grant_type=refresh_token", { refresh_token: next })).status).toBe(200);

      // The address can change at Apple. The person stays the same.
      const later = await arrive({ sub: `a-${address}`, email: newAddress() });
      await expect(userOf(later)).resolves.toMatchObject({ id: user.id, email: address });
    });

    it("takes the address Apple makes for somebody who hides theirs", async () => {
      const address = `${h.runId}.hidden@privaterelay.appleid.com`.toLowerCase();
      const answer = await arrive({ sub: "a-hidden", email: address, is_private_email: "true" });
      await expect(userOf(answer)).resolves.toMatchObject({ email: address });
    });

    it("joins the account that has the address, and still asks for its second factor", async () => {
      const { app, address, user } = await newPerson();
      const { data } = await app.auth.mfa.enroll({ factorType: "totp" });
      if (data?.type !== "totp") throw new Error("no authenticator was set up");
      await app.auth.mfa.challengeAndVerify({ factorId: data.id, code: codeFrom(data.totp.secret) });

      const answer = await arrive({ sub: `a-${address}`, email: address });
      const { access_token: token, user: joined } = await answer.json<{ access_token: string; user: { id: string } }>();
      expect(joined).toMatchObject({ id: user.id, app_metadata: { providers: ["email", "apple"] } });
      await vi.waitFor(() => {
        expect(emailsTo(address).map(({ subject }) => subject)).toContain("Apple can now open your Loonext account");
      });
      expect(decodeJwt(token).aal).toBe("aal1");
      await expect(codeOf(await send("PUT", "/user", { password: OTHER_PASSWORD }, token))).resolves.toBe("insufficient_aal");
    });

    it("throws out what a stranger set up for an address they never proved", async () => {
      const address = newAddress();
      await device().auth.signUp({ email: address, password: OTHER_PASSWORD, options: { data: { full_name: "Mallory" } } });
      const answer = await arrive({ sub: `a-${address}`, email: address });
      await expect(userOf(answer)).resolves.toMatchObject({ app_metadata: { providers: ["apple"] } });
      expect((await signIn(address, OTHER_PASSWORD)).error).toMatchObject({ code: "invalid_credentials" });
    });

    it("refuses a token that isn't for our app, isn't Apple's, or is old", async () => {
      const address = newAddress();
      const now = Math.floor(Date.now() / 1000);
      const { privateKey: strangersKey } = await generateKeyPair("RS256");
      const wrong: Record<string, unknown>[] = [
        { aud: "com.somebody.else" }, { iss: "https://accounts.google.com" },
        { iat: now - 1200 }, { iat: now - 1200, exp: now - 600 }, { nonce: "something else" }, { nonce: undefined },
        { sub: undefined }, { iat: undefined }, { exp: undefined },
      ];
      for (const claims of wrong) {
        await expect(codeOf(await arrive({ sub: `a-${address}`, email: address, ...claims }))).resolves.toBe("bad_jwt");
      }
      const nonce = newNonce();
      const forged = await tokenFrom({ sub: `a-${address}`, email: address }, nonce, strangersKey);
      const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${forged.split(".")[1]}.`;
      for (const token of [forged, unsigned, "nonsense"]) {
        await expect(codeOf(await bring(token, nonce))).resolves.toBe("bad_jwt");
      }
      expect(h.sql(`select count(*) from auth.users where email = '${address}'`).trim()).toBe("0");
    });

    it("opens one session for each token", async () => {
      const address = newAddress();
      const nonce = newNonce();
      const token = await tokenFrom({ sub: `a-${address}`, email: address }, nonce);
      expect((await bring(token, nonce)).status).toBe(200);
      await expect(codeOf(await bring(token, nonce))).resolves.toBe("bad_jwt");
    });

    it("refuses an address Apple hasn't checked, and somebody without one", async () => {
      for (const claims of [{ email: newAddress(), email_verified: false }, { email: newAddress(), email_verified: "false" }, {}]) {
        const answer = await arrive({ sub: `a-nobody-${h.runId}`, ...claims });
        await expect(codeOf(answer)).resolves.toBe("provider_email_needs_verification");
      }
    });

    it("lets nobody into a closed account, or in with another provider's name", async () => {
      const { address, user } = await newPerson();
      h.sql(`update auth.users set banned_until = now() + interval '1 day' where id = '${user.id}'`);
      await expect(codeOf(await arrive({ sub: `a-${address}`, email: address }))).resolves.toBe("user_banned");
      const nonce = newNonce();
      const token = await tokenFrom({ sub: `a-${address}`, email: address }, nonce);
      await expect(codeOf(await bring(token, nonce, "google"))).resolves.toBe("validation_failed");
    });
  });

  describe("what the server asks for itself", () => {
    const admin = () => getDb(getEnv(h.env)).auth.admin;

    it("looks people up, and only from inside", async () => {
      const { user, address, session } = await newPerson();
      expect((await admin().getUserById(user.id)).data.user).toMatchObject({ id: user.id, email: address });
      expect((await admin().getUserById(crypto.randomUUID())).error).toMatchObject({ code: "user_not_found", status: 404 });
      for (const token of [session.access_token, String(h.env.SUPABASE_SECRET_KEY)]) {
        const outside = await api(`/admin/users/${user.id}`, { headers: { Authorization: `Bearer ${token}`, apikey: token } });
        expect(outside.status).toBe(404);
      }
    });

    it("invites somebody, whose link signs them in", async () => {
      const address = newAddress();
      const made = await admin().generateLink({ type: "invite", email: address, options: { data: { locale: "en" } } });
      expect(made.error).toBeNull();
      const opened = await device().auth.verifyOtp({ token_hash: made.data.properties?.hashed_token ?? "", type: "invite" });
      expect(opened.data.user).toMatchObject({ email: address, user_metadata: { locale: "en" } });
      const twice = await admin().generateLink({ type: "invite", email: address });
      expect(twice.error).toMatchObject({ code: "email_exists" });
    });

    it("closes an account for good", async () => {
      const { app, user, address } = await newPerson();
      const closed = await admin().updateUserById(user.id, {
        email: `closed.${h.runId}@loonext.test`, ban_duration: "876000h", user_metadata: {},
      });
      expect(closed.error).toBeNull();
      expect((await app.auth.getUser()).error).toMatchObject({ name: "AuthSessionMissingError" });
      expect((await signIn(address)).error).toMatchObject({ code: "invalid_credentials" });
    });
  });

  it("keeps what somebody says about themselves small, and whole", async () => {
    const { session } = await newPerson();
    const answers: number[] = [];
    for (const name of ["a", "b", "c"]) {
      answers.push((await send("PUT", "/user", { data: { [name]: "x".repeat(4000) } }, session.access_token)).status);
    }
    expect(answers).toEqual([200, 200, 400]);
    const nul = await send("PUT", "/user", { data: { name: "\u0000" } }, session.access_token);
    expect(nul.status).toBe(400);
  });

  it("lets a website other than ours do nothing", async () => {
    const answer = async (origin: string) =>
      (await api("/token", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST" } }))
        .headers.get("Access-Control-Allow-Origin");
    await expect(answer(String(h.env.APP_ORIGIN))).resolves.toBe(h.env.APP_ORIGIN);
    await expect(answer("https://evil.example")).resolves.toBeNull();
  });

  it("shows the public half of its keys and nothing else", async () => {
    const { keys } = await (await api("/.well-known/jwks.json")).json<{ keys: object[] }>();
    expect(Object.keys(keys[0]).toSorted()).toEqual(["alg", "crv", "key_ops", "kid", "kty", "use", "x", "y"]);
  });
});
