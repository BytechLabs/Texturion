import { describe, expect, it } from "vitest";

import { MEMBER_ROLES } from './capabilities';
import type { MemberRole } from './capabilities';
import { shouldShowOrientation } from "./member-orientation";

/**
 * #286 — "An invited member sees a short, skippable, member-specific
 * orientation on first sign-in."
 *
 * The decision is small and it is on three clients. A phone that disagrees
 * with the web about whether somebody is new shows them the flow twice, or
 * never — so the vectors here are shared with the Kotlin and Swift ports.
 */
describe("who sees the joining orientation", () => {
  it("shows it to the person it was written for", () => {
    expect(shouldShowOrientation("member", false)).toBe(true);
  });

  it("never shows it to somebody who has already been through it", () => {
    // The server's answer for THIS membership, so a skip on a phone is a skip
    // on the laptop too. That is the whole reason it is not a device flag.
    for (const role of MEMBER_ROLES) {
      expect(shouldShowOrientation(role, true), role).toBe(false);
    }
  });

  it("shows nothing while the answer is still in flight", () => {
    // `undefined` is "we have not asked yet". Flashing it at somebody who
    // has been here for months is worse than the wait.
    for (const role of MEMBER_ROLES) {
      expect(shouldShowOrientation(role, undefined), role).toBe(false);
    }
  });

  it("does not orient the person who built the workspace", () => {
    // They walked a five-step wizard and chose this product. #405 already
    // drew this line for the first-run checklist and it is the same line: not
    // a filtered version of the owner's flow, a different one.
    expect(shouldShowOrientation("owner", false)).toBe(false);
    expect(shouldShowOrientation("admin", false)).toBe(false);
  });

  it("does not orient a role that does not answer customers", () => {
    // #315: a read-only observer and a bookkeeper are not lesser members —
    // they are different sets, and this is about answering customers.
    expect(shouldShowOrientation("read_only", false)).toBe(false);
    expect(shouldShowOrientation("bookkeeper", false)).toBe(false);
  });

  it("shows nothing to a role this build has never heard of", () => {
    // What a client one release behind the server sees. Least privilege here
    // means least interruption.
    expect(shouldShowOrientation("superuser" as MemberRole, false)).toBe(false);
    expect(shouldShowOrientation(null, false)).toBe(false);
    expect(shouldShowOrientation(undefined, false)).toBe(false);
  });
});
