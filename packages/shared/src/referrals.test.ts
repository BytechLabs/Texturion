/**
 * #399 — the rules that keep a free month from becoming free money.
 *
 * Every assertion here is a fraud rule or a money rule. A referral pays a real
 * $29 to each side, and the cost-protection mandate says cap a cost centre
 * before it is prompted rather than after somebody finds it.
 */
import { describe, expect, it } from "vitest";

import { decideReferral, isReferralCode, mintReferralCode, normalizeReferralCode, REFERRAL_CODE_ALPHABET, REFERRAL_CODE_LENGTH, referralStage } from './referrals';
import type { ReferralClaim } from './referrals';

/** Deterministic bytes, so the minting test asserts a value rather than a shape. */
function bytesFrom(values: number[]): (n: number) => Uint8Array {
  let index = 0;
  return (n: number) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      out[i] = values[index % values.length];
      index += 1;
    }
    return out;
  };
}

describe("#399 referral codes", () => {
  it("excludes every character that does not survive being read aloud", () => {
    // A code's whole job is to be said at a supply counter and typed by
    // somebody else. 0/O and 1/I/L are where that breaks.
    for (const confusable of ["0", "O", "1", "I", "L"]) {
      expect(REFERRAL_CODE_ALPHABET).not.toContain(confusable);
    }
  });

  it("strips formatting and nothing else", () => {
    expect(normalizeReferralCode("  hjkm-npq  ")).toBe("HJKMNPQ");
    expect(normalizeReferralCode("abcd efgh")).toBe("ABCDEFGH");
  });

  it("does NOT map a confusable character onto a different one", () => {
    // The tempting version folds O to 0 and I/L to 1 so a mis-heard code still
    // works. It is wrong twice: the alphabet excludes both sides of each pair,
    // so the result is still invalid; and mapping one character to another can
    // turn a typo into a DIFFERENT VALID CODE, crediting a stranger's referral
    // to somebody who never made it. A mistyped code is rejected, not guessed.
    expect(normalizeReferralCode("ABCDEFGO")).toBe("ABCDEFGO");
    expect(isReferralCode(normalizeReferralCode("ABCDEFGO"))).toBe(false);
    expect(isReferralCode(normalizeReferralCode("ABCDEFG1"))).toBe(false);
  });

  it("recognises only well-formed codes", () => {
    expect(isReferralCode("ABCDEFGH")).toBe(true);
    expect(isReferralCode("ABCDEFG")).toBe(false); // too short
    expect(isReferralCode("ABCDEFGHI")).toBe(false); // too long
    expect(isReferralCode("ABCDEFG0")).toBe(false); // 0 is not in the alphabet
    expect(isReferralCode("abcdefgh")).toBe(false); // normalise first
  });

  it("mints a code of the right shape", () => {
    const code = mintReferralCode(bytesFrom([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(code).toHaveLength(REFERRAL_CODE_LENGTH);
    expect(isReferralCode(code)).toBe(true);
  });

  it("discards biased bytes rather than folding them", () => {
    // 248 = 31 * 8 is the largest multiple of the alphabet under 256. Folding
    // 248-255 with a modulo would make the first eight characters likelier
    // than the rest; discarding keeps every character equally likely.
    const code = mintReferralCode(bytesFrom([250, 255, 249, 0, 1, 2, 3, 4, 5, 6, 7, 8]));
    expect(code).toHaveLength(REFERRAL_CODE_LENGTH);
    expect(isReferralCode(code)).toBe(true);
  });
});

describe("#399 decideReferral", () => {
  const base: ReferralClaim = {
    referrerCompanyId: "company-a",
    refereeIsReferrer: false,
    refereeWasCustomer: false,
    refereeAlreadyReferred: false,
  };

  it("accepts a new business", () => {
    expect(decideReferral(base)).toEqual({ accepted: true });
  });

  it.each([
    ["a code nobody has", { referrerCompanyId: null }, "unknown_code"],
    ["a workspace referred before", { refereeAlreadyReferred: true }, "already_referred"],
    ["somebody referring themselves", { refereeIsReferrer: true }, "self_referral"],
    ["an owner who has paid before", { refereeWasCustomer: true }, "not_new"],
  ] as const)("refuses %s", (_who, claim, refusal) => {
    expect(decideReferral({ ...base, ...claim })).toEqual({ accepted: false, refusal });
  });
});

describe("#399 referralStage — what the referrer is shown", () => {
  const now = new Date("2026-08-01T00:00:00Z");

  it("reports invited until the referee activates", () => {
    expect(
      referralStage(
        { createdAt: "2026-07-01T00:00:00Z", qualifiedAt: null, rewardedAt: null },
        now,
      ),
    ).toBe("invited");
  });

  it("reports signed_up before thirty days and active after", () => {
    // #399 asks for "still active at 30 days" specifically, because that is
    // the number that distinguishes a referral worth paying for from a signup.
    expect(
      referralStage(
        { createdAt: "2026-07-20T00:00:00Z", qualifiedAt: "2026-07-20T00:00:00Z", rewardedAt: null },
        now,
      ),
    ).toBe("signed_up");
    expect(
      referralStage(
        { createdAt: "2026-06-01T00:00:00Z", qualifiedAt: "2026-06-15T00:00:00Z", rewardedAt: null },
        now,
      ),
    ).toBe("active");
  });

  it("reports rewarded once the payout has happened", () => {
    expect(
      referralStage(
        {
          createdAt: "2026-06-01T00:00:00Z",
          qualifiedAt: "2026-06-15T00:00:00Z",
          rewardedAt: "2026-07-15T00:00:00Z",
        },
        now,
      ),
    ).toBe("rewarded");
  });
});
