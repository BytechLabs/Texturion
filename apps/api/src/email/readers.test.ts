import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { completeEnv } from "../test/support";
import { alarmWords } from "../audit/bulk-contact-alarm";
import { cancellationWords } from "../billing/cancellation-notice";
import { nearCeilingWords } from "../billing/carrier-ceiling";
import { heldNumbersCopy } from "../billing/number-allowance";
import { budgetAlertCopy } from "../messaging/notification-budget-alert";
import { recapWords } from "../reports/monthly-recap";
import { backupOwnerWords, departureWords } from "../routes/team";
import * as numbers from "../telnyx/emails";
import { numberLeavesCopy } from "../telnyx/portout";
import {
  accountDeletedEmail, accountDeletionPlannedEmail, workspaceClosedEmail, workspacePurgedEmail,
  workspaceReopenedEmail,
} from "../workspace/deletion-emails";
import { readyWords } from "../workspace/export";
import { retentionWords } from "../workspace/retention-notice";
import { emailReaders, emailTeam, readerOf } from "./readers";
import type { WriteEmail } from "./readers";

const sent = vi.hoisted(() => vi.fn());
vi.mock("./send", () => ({ sendEmail: sent }));

const env = completeEnv();

/** People of a workspace, each with the language kept beside their address. */
function crew(people: Record<string, { email: string; locale?: string } | null>): SupabaseClient {
  const members = { data: Object.keys(people).map((user_id) => ({ user_id })), error: null };
  const query = { select: () => query, eq: () => query, is: () => query, in: async () => members };
  return {
    from: () => query,
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const person = people[id];
          return {
            data: { user: person && { email: person.email, user_metadata: { locale: person.locale } } },
            error: null,
          };
        },
      },
    },
  } as unknown as SupabaseClient;
}

const hello: WriteEmail = (locale) => ({ subject: locale === "fr-CA" ? "Bonjour" : "Hello", text: "…" });

beforeEach(() => {
  sent.mockReset();
  sent.mockResolvedValue({ id: "email-1" });
});

describe(emailTeam, () => {
  it("writes to each person in the language they read", async () => {
    const db = crew({
      a: { email: "dana@example.com", locale: "en" },
      b: { email: "luc@example.com", locale: "fr-CA" },
      c: { email: "sam@example.com" },
    });
    await expect(emailTeam(env, db, "c1", "numbers.manage", hello, { idempotencyKey: "k" })).resolves.toBe(true);
    expect(sent.mock.calls.map(([, { to, subject, locale, idempotencyKey }]) =>
      ({ to, subject, locale, idempotencyKey }))).toEqual([
      { to: ["dana@example.com", "sam@example.com"], subject: "Hello", locale: "en", idempotencyKey: "k:en" },
      { to: ["luc@example.com"], subject: "Bonjour", locale: "fr-CA", idempotencyKey: "k:fr-CA" },
    ]);
  });

  it("still writes to the others when one language fails, and says so", async () => {
    sent.mockRejectedValueOnce(new Error("refused"));
    const readers = new Map<Locale, string[]>([["en", ["a@example.com"]], ["fr-CA", ["b@example.com"]]]);
    await expect(emailReaders(env, readers, hello)).rejects.toThrow("email could not be sent");
    expect(sent).toHaveBeenCalledTimes(2);
  });
});

describe(readerOf, () => {
  it("has nobody for an account that was deleted", async () => {
    await expect(readerOf(crew({ a: { email: "x@account.invalid" } }), "a")).resolves.toBeNull();
    await expect(readerOf(crew({ a: null }), "a")).resolves.toBeNull();
  });
});

const NUMBER = "+14165550100";
const OTHER = "+14165550101";
const link = "https://app.loonext.com/settings/billing";
const held = [{ id: "h", number_e164: NUMBER, suspended_at: null }];
const recap = { leads: 40, answered: 38, unanswered: 2, median_seconds: 300 };
const budget = { companyName: "Acme", limit: 100, inboxUrl: link };

const EMAILS: Record<string, WriteEmail> = {
  "number still being set up": numbers.provisioningDelayedCopy("Acme"),
  "US texting is live": numbers.usTextingLiveCopy("Acme", env),
  "US texting approved while paused": numbers.usTextingApprovedWhilePausedCopy("Acme", env),
  "US registration sent back": numbers.registrationRejectedCopy("Acme", "EIN_MISMATCH", env),
  "US registration sent back with a code": numbers.registrationRejectedCopy("Acme", "SPI_REJECT_47", env),
  "US registration sent back in words": numbers.registrationRejectedCopy("Acme", "Terms page could not be opened", env),
  "US registration suspended": numbers.registrationSuspendedCopy("Acme", ""),
  "US registration back": numbers.registrationReinstatedCopy("Acme", env),
  "US registration back while paused": numbers.registrationReinstatedWhilePausedCopy("Acme", env),
  "code for the US registration": numbers.otpNudgeCopy("Acme", env),
  "one submission left": numbers.submissionsNearlyUsedCopy("Acme", "review", env),
  "one restart left": numbers.submissionsNearlyUsedCopy("Acme", "reactivation", env),
  "submissions used": numbers.submissionsUsedCopy("Acme"),
  "transfer asked for": numbers.portSubmittedCopy(NUMBER, env),
  "transfer asked for, by text": numbers.portSubmittedCopy(NUMBER, env, true),
  "transfer has a day": numbers.portFocConfirmedCopy(NUMBER, "2026-07-20T17:00:00Z", env),
  "transfer has no day yet": numbers.portFocConfirmedCopy(NUMBER, null, env),
  "transfer sent back": numbers.portExceptionCopy(NUMBER, "ACCOUNT_NUMBER_MISMATCH", env),
  "texting is late": numbers.portMessagingExceptionCopy(NUMBER),
  "old campaign": numbers.portAssignmentBlockedCopy(NUMBER, env),
  "transfer done": numbers.portCompletedCopy(NUMBER, env),
  "papers for a transfer": numbers.portDocumentsNeededCopy(NUMBER, env),
  "transfer cancelled": numbers.portBridgeAfterCancelCopy(NUMBER, OTHER, env),
  "temporary number to release": numbers.portBridgeReleaseNudgeCopy(NUMBER, OTHER, env),
  "number on hold": heldNumbersCopy({ companyName: "Acme", plan: "starter", allowance: 1, held, billingUrl: link }),
  "monthly recap": recapWords({ companyName: "Acme", current: recap, baselineMedian: 900, appOrigin: env.APP_ORIGIN, settingsUrl: link }),
  "monthly recap, only callers left": recapWords({
    companyName: "Acme", baselineMedian: 900, appOrigin: env.APP_ORIGIN, settingsUrl: link,
    current: { ...recap, unanswered: 0, missed_callers: { total: 4, reached: 3, unreached: 1 } },
  }),
  "email alerts nearly used": budgetAlertCopy({ ...budget, channel: "email", threshold: 80 }),
  "email alerts used": budgetAlertCopy({ ...budget, channel: "email", threshold: 100 }),
  "push alerts nearly used": budgetAlertCopy({ ...budget, channel: "push", threshold: 80 }),
  "push alerts used": budgetAlertCopy({ ...budget, channel: "push", threshold: 100 }),
  "workspace closed": workspaceClosedEmail({
    companyName: "Acme", purgeAfter: "2026-08-20T00:00:00Z", numbersHeld: 1, signInUrl: link, notMeUrl: link,
  }),
  "workspace reopened": workspaceReopenedEmail({
    companyName: "Acme", planRunning: false, charged: (locale) => (locale === "fr-CA" ? "4 $" : "$4"), billingUrl: link,
  }),
  "workspace erased": workspacePurgedEmail({
    companyName: "Acme", purgedAt: new Date("2026-08-20T00:00:00Z"), calendarCleanupUnconfirmed: true,
  }),
  "number being taken away": numberLeavesCopy("Acme", NUMBER, "pending"),
  "number taken away": numberLeavesCopy("Acme", NUMBER, "ported"),
  "plan cancelled": cancellationWords("Acme", new Date("2026-08-20T00:00:00Z"), new Date("2026-09-19T00:00:00Z"), link),
  "plan cancelled, no dates": cancellationWords("Acme", null, null, link),
  ...Object.fromEntries((["workspace_exported", "history_exported", "exported", "bulk_deleted"] as const).map((event) => [
    `big change: ${event}`,
    alarmWords({ event, actor: "sam@example.com", company: "Acme", count: 340, actions: 2, auditLog: link }),
  ])),
  "old messages": retentionWords({
    company_id: "c", company_name: "Acme", window_days: 2555, message_count: 1200, oldest_at: "2019-03-04T00:00:00Z",
  }, env),
  "export ready": readyWords(link),
  "near the carriers' limit": nearCeilingWords(1600, 2000),
  "somebody left": departureWords("sam@example.com", "Acme", { conversations: 1, tasks: 2, bookings: 2 }, env.APP_ORIGIN),
  "somebody with conversations left": departureWords("sam@example.com", "Acme", { conversations: 2, tasks: 1, bookings: 0 }, env.APP_ORIGIN),
  "somebody with tasks left": departureWords("sam@example.com", "Acme", { conversations: 0, tasks: 2, bookings: 0 }, env.APP_ORIGIN),
  "name a backup owner": backupOwnerWords("Acme", link),
  "account deleted later": accountDeletionPlannedEmail({ dueAt: "2026-08-20T00:00:00Z", signInUrl: link }),
  "account deleted": accountDeletedEmail({ workspacesLeft: 2 }),
};

describe("the button in the email about somebody who left", () => {
  it("opens the list that the work nobody has now is in", () => {
    expect(EMAILS["somebody left"]("en").text).toContain("/tasks/planner");
    expect(EMAILS["somebody with conversations left"]("en").text).toMatch(/Open your inbox: \S+\/inbox\?assignee=none$/);
    expect(EMAILS["somebody with tasks left"]("en").text).toMatch(/Open your tasks: \S+\/tasks\?unassigned=1$/);
  });
});

const facts = (text: string) => ({
  links: text.match(/https?:\/\/\S+/g) ?? [],
  numbers: text.match(/\(\d{3}\) \d{3}-\d{4}/g) ?? [],
  paragraphs: text.trim().split("\n\n").length,
});

describe("every email in both languages", () => {
  it.each(Object.entries(EMAILS))("%s", (_name, write) => {
    const [en, fr] = [write("en"), write("fr-CA")];
    expect(fr.subject).not.toBe(en.subject);
    expect(facts(fr.text)).toEqual(facts(en.text));
    expect(fr.text.replaceAll(/https?:\S+/g, "")).not.toMatch(/\b(the|your|you|and|with|is)\b/i);
    expect(fr.text).not.toMatch(/devis|opérateur/i);
    // An ordinary space stands before these in French, except inside a link.
    expect(`${fr.subject}\n${fr.text}`.replaceAll(/https?:\S+/g, "")).not.toMatch(/[^\s][:?!;]/);
    expect(`${en.subject}${en.text}`).not.toMatch(/—|[\u{1F300}-\u{1FAFF}]/u);
  });
});
