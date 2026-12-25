import { beforeEach, describe, expect, it, vi } from "vitest";

import { pushNumberNotice } from "./number-notice";
import { numberNoticeWords } from "./number-notice-copy";

const pushConsequentialNotice = vi.hoisted(() => vi.fn());
vi.mock("../billing/consequential-push", () => ({ pushConsequentialNotice }));

const NUMBER = "+14155550123";

describe(pushNumberNotice, () => {
  beforeEach(() => pushConsequentialNotice.mockReset());

  it("goes to the people who manage numbers, and opens the page that fixes it", async () => {
    await pushNumberNotice({} as never, {} as never, { companyId: "co", kind: "transferRejected", number: NUMBER });
    expect(pushConsequentialNotice).toHaveBeenCalledWith({}, {}, expect.objectContaining({
      companyId: "co",
      capability: "numbers.manage",
      path: "/settings/numbers",
      collapseKey: `number-notice:transferRejected:${NUMBER}`,
    }));
  });

  it("speaks the reader's language", async () => {
    await pushNumberNotice({} as never, {} as never, { companyId: "co", kind: "registrationRejected" });
    const notice = pushConsequentialNotice.mock.lastCall?.at(2);
    expect(notice.title("en")).toBe("US texting needs a change");
    expect(notice.title("fr-CA")).toBe("Textos vers les É.-U. : à corriger");
  });
});

describe(numberNoticeWords, () => {
  it("names the day a number moves, in the reader's words", () => {
    expect(numberNoticeWords("en", "transferDate", NUMBER, "2027-01-05T13:30:00Z").title)
      .toBe("Your number moves on January 5");
    expect(numberNoticeWords("fr-CA", "transferDate", NUMBER, "2027-01-05T13:30:00Z").title)
      .toBe("Votre numéro arrive le 5 janvier");
  });

  it("says a date is set when the carrier gave none", () => {
    expect(numberNoticeWords("en", "transferDate", NUMBER).title).toBe("Your number has a moving date");
  });
});
