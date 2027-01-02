/**
 * #482 / #239 — the monthly recap.
 *
 * The copy IS the feature, and the way it fails is by drifting into
 * congratulation. So most of what is pinned here is what it must be willing to
 * say on a bad month, and what it must refuse to say at all.
 */
import { describe, expect, it } from "vitest";

import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { emailRoute } from '../telnyx/test-support';
import type { SentEmailCapture } from '../telnyx/test-support';
import {
  MEANINGFUL_CHANGE_RATIO,
  RECAP_WINDOW_DAYS,
  recapDirection,
  recapWords,
  runResponseTimeRecapJob,
} from "./monthly-recap";
import { EMAIL_URL } from "../test/email-support";

const recapText = (input: Omit<Parameters<typeof recapWords>[0], "settingsUrl" | "appOrigin">) =>
  recapWords({ ...input, appOrigin: "https://app.loonext.com", settingsUrl: "https://app.loonext.com/settings/notifications" })("en").text;

const base = {
  companyName: "Bright Spark Electrical",
  current: { leads: 40, answered: 38, unanswered: 2, median_seconds: 300 },
  baselineMedian: 900,
};

describe(recapDirection, () => {
  it("calls a real improvement an improvement", () => {
    expect(recapDirection(300, 900)).toBe("faster");
  });

  it("calls a real regression a regression", () => {
    // The guard that matters most. A recap that only ever congratulates is an
    // advertisement, and people stop reading advertisements.
    expect(recapDirection(900, 300)).toBe("slower");
  });

  it("refuses to dress a wobble as a change", () => {
    // Without a floor, a median that moved two seconds would be reported as an
    // improvement — noise dressed as an insight, and the fastest way to teach
    // somebody that this email means nothing.
    const baseline = 600;
    const wobble = baseline * (MEANINGFUL_CHANGE_RATIO / 2);
    expect(recapDirection(baseline - wobble, baseline)).toBe("steady");
    expect(recapDirection(baseline + wobble, baseline)).toBe("steady");
  });

  it("says NOTHING rather than steady when there is no arc", () => {
    // #239's rule: a workspace with no baseline does not get an invented one.
    // Null is distinct from "steady" because the caller sends no email at all
    // in this case — "we have nothing to say" and "nothing changed" are
    // different emails.
    expect(recapDirection(300, null)).toBeNull();
    expect(recapDirection(null, 900)).toBeNull();
    expect(recapDirection(null, null)).toBeNull();
    // A zero baseline would divide the threshold into nonsense.
    expect(recapDirection(300, 0)).toBeNull();
  });
});

describe(recapWords, () => {
  it("leads with the number and the window", () => {
    const text = recapText(base);
    expect(text).toContain("Bright Spark Electrical");
    expect(text).toContain("5 min");
    expect(text).toContain(`last ${RECAP_WINDOW_DAYS} days`);
  });

  it("tells a crew that got SLOWER, in plain words", () => {
    const text = recapText({ ...base, current: { ...base.current, median_seconds: 1800 }, baselineMedian: 300 });
    expect(text).toContain("slower than when you started");
    // And without a scold. The owner knows their month was busy; what they
    // need is the number, not our opinion of it.
    for (const scold of ["should", "need to", "must", "unacceptable", "worse"]) {
      expect(text.toLowerCase(), `copy must not say "${scold}"`).not.toContain(scold);
    }
  });

  it("names the unanswered leak", () => {
    // A workspace can improve this median by ignoring more leads, so a recap
    // reporting only the median would reward exactly the behaviour it exists
    // to discourage.
    expect(recapText(base)).toContain("2 of 40 new customers never got an answer");
  });

  it("opens the people it counts, and the calls when only callers are left", () => {
    expect(recapText(base)).toContain("\n\nSee who they are: https://app.loonext.com/for-you?panel=response_time\n\n");
    const callers = (unreached: number) =>
      recapText({
        ...base,
        current: { leads: 40, answered: 40, unanswered: 0, median_seconds: 300, missed_callers: { total: 4, reached: 4 - unreached, unreached } },
      });
    expect(callers(1)).toContain("\n\nOpen missed calls: https://app.loonext.com/calls?outcome=missed\n\n");
    expect(callers(0)).not.toContain("/calls?outcome=missed");
  });

  it("says nothing about the leak when there is none", () => {
    const text = recapText({
      ...base,
      current: { leads: 40, answered: 40, unanswered: 0, median_seconds: 300 },
    });
    expect(text).not.toContain("never got an answer");
  });

  it("counts one unanswered customer as a person", () => {
    const text = recapText({
      ...base,
      current: { leads: 1, answered: 0, unanswered: 1, median_seconds: 300 },
    });
    expect(text).toContain("1 of 1 new customer never got an answer");
    expect(text).not.toContain("1 customers");
  });

  it("always says how to stop receiving it", () => {
    // It is an unsolicited monthly send. An opt-out somebody has to hunt for
    // is an opt-out that becomes a spam report.
    expect(recapText(base)).toContain("To stop these emails, turn them off in Settings: https://app.loonext.com/settings/notifications");
  });

  it("carries no customer content", () => {
    // SPEC §10. Everything in this email is a count, a duration or the
    // workspace's own name — there is no path here to a message, a contact or
    // a number, and this pins that the shape stays that way.
    const text = recapText(base);
    expect(text).not.toMatch(/\+\d{7,}/);
    expect(text).not.toContain("@");
  });
});

describe(runResponseTimeRecapJob, () => {
  const env = completeEnv();
  const COMPANY = "cccccccc-0000-4000-8000-00000000000c";
  const OWNER = "10000000-aaaa-4000-8000-000000000001";

  function setup(failFirstSend = false) {
    const sb = supabaseStub(env);
    sb.on("GET", "/rest/v1/companies", () => [
      { id: COMPANY, name: "Bright Spark", created_at: "2026-01-01T00:00:00Z" },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_response_time_stats", () =>
      ({ leads: 10, answered: 10, unanswered: 0, median_seconds: 120 }),
    );
    sb.on("POST", "/rest/v1/rpc/api_response_time_baseline", () => ({
      baseline: {
        since: "2026-01-20T00:00:00Z", until: "2026-02-03T00:00:00Z",
        leads: 10, answered: 10, median_seconds: 900,
      },
    }));
    sb.on("GET", "/rest/v1/company_members", () => [
      { company_id: COMPANY, user_id: OWNER },
    ]);
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", `/auth/v1/admin/users/${OWNER}`, () => ({
      id: OWNER,
      email: "owner@example.test",
    }));
    let claimed = false;
    sb.on("POST", "/rest/v1/email_ledger", ({ body }) => {
      expect(body).toEqual({ company_id: COMPANY, email_key: "response_recap:2026-11" });
      if (claimed) return [];
      claimed = true;
      return [{ email_key: "response_recap:2026-11" }];
    });
    sb.on("DELETE", "/rest/v1/email_ledger", ({ url }) => {
      expect(url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
      expect(url.searchParams.get("email_key")).toBe("eq.response_recap:2026-11");
      claimed = false;
      return new Response(null, { status: 204 });
    });
    const emails: SentEmailCapture[] = [];
    let failNextSend = failFirstSend;
    stubFetch(async (url, request) => {
      if (failNextSend && url.href === EMAIL_URL) {
        failNextSend = false;
        return Response.json({ message: "Provider unavailable" }, { status: 400 });
      }
      const mail = await emailRoute(emails)(url, request);
      return mail ?? sb.route(url, request);
    });
    return { emails, sb };
  }

  it("sends the first run of the month and nothing on a second run", async () => {
    const { emails } = setup();
    await runResponseTimeRecapJob(env, new Date("2026-11-01T14:35:00Z"));
    await runResponseTimeRecapJob(env, new Date("2026-11-02T14:35:00Z"));
    expect(emails).toHaveLength(1);
  });

  it("retries a failed send on the next run in the same month", async () => {
    const { emails, sb } = setup(true);
    await runResponseTimeRecapJob(env, new Date("2026-11-01T14:35:00Z"));
    expect(emails).toHaveLength(0);
    expect(sb.find("DELETE", "/rest/v1/email_ledger")).toHaveLength(1);

    await runResponseTimeRecapJob(env, new Date("2026-11-02T14:35:00Z"));
    await runResponseTimeRecapJob(env, new Date("2026-11-03T14:35:00Z"));
    expect(emails).toHaveLength(1);
  });
});
