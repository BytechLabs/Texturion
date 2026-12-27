/**
 * The audit log is read by somebody looking for the one line that matters,
 * often after something went wrong. Every kind of change has to say who did
 * what to whom, in the language they read.
 */
import { describe, expect, it } from "vitest";

import { AUDIT_KINDS, auditActionsOfKind, auditSentence } from "./sentence";
import type { AuditSentenceRow } from "./sentence";

const EN = { locale: "en", timeZone: "America/New_York" } as const;
const FR = { locale: "fr-CA", timeZone: "America/Toronto" } as const;

const EVERY_ACTION = AUDIT_KINDS.flatMap((kind) => auditActionsOfKind(kind));

/** Statuses the database triggers record. */
const STATUSES = [
  "active", "provisioning", "suspended", "released", "provision_failed", "ported_out",
  "draft", "in-process", "submitted", "exception", "foc-date-confirmed", "ported",
  "cancel-pending", "cancelled", "pending", "approved", "rejected", "past_due", "unpaid",
  "canceled", "completed", "failed", "action-required", "running", "ready", "reauth_required",
  "disconnected", "revoked", "requested", "paid", "expired", "sent", "viewed", "accepted",
  "declined", "withdrawn", "won", "lost", "a_status_from_next_year",
];

function row(overrides: Partial<AuditSentenceRow>): AuditSentenceRow {
  return {
    actor_user_id: "u-1",
    actor_name: "Sam Rivera",
    action: "member.left",
    target_type: "member",
    target_name: null,
    before: {},
    after: {},
    ...overrides,
  };
}

describe("the sentence of an audit row", () => {
  it.each([
    ["Sam Rivera removed Dana Lee from the workspace", {
      action: "member.deactivated", target_name: "Dana Lee",
    }],
    ["Sam Rivera changed Dana Lee from Member to Admin", {
      action: "member.role_changed", target_name: "Dana Lee",
      before: { role: "member" }, after: { role: "admin" },
    }],
    ["Sam Rivera invited dana@example.com as View only", {
      action: "member.invited", target_type: "invite",
      after: { email: "dana@example.com", role: "read_only" },
    }],
    ["Sam Rivera made an invite link for Jake as Member", {
      action: "member.invite_link_made", target_type: "invite", after: { role: "member", name: "Jake" },
    }],
    ["Sam Rivera hid (415) 555-0100 from Dana Lee", {
      action: "member.number_changed", target_name: "Dana Lee", after: { number: "+14155550100", level: "none" },
    }],
    ["Sam Rivera let Dana Lee use (415) 555-0100, notes only", {
      action: "member.number_changed", target_name: "Dana Lee", after: { number: "+14155550100", level: "note" },
    }],
    ["Sam Rivera limited (415) 555-0100 to 3 people, notes only", {
      action: "number_access.changed", target_type: "phone_number", target_name: "+14155550100",
      after: { access: "people", people: 3, level: "note" },
    }],
    ["Sam Rivera moved the conversation with Maria Alvarez to the Trash", {
      action: "record.deleted", target_type: "conversation", target_name: "Maria Alvarez",
    }],
    [`Sam Rivera moved "Swap the faucet" to the Trash`, {
      action: "record.deleted", target_type: "task", target_name: "Swap the faucet",
    }],
    ["Sam Rivera erased a task for good", { action: "record.purged", target_type: "task" }],
    ["Loonext erased a voicemail from a customer after 30 days in the Trash", {
      action: "record.purged", target_type: "voicemail", actor_user_id: null, actor_name: null,
      after: { by: "trash_expiry" },
    }],
    ["Maria Alvarez texted STOP", {
      action: "opt_out.recorded", target_type: "conversation", target_name: "Maria Alvarez",
      actor_user_id: null, actor_name: null, after: { source: "stop_keyword" },
    }],
    ["Sam Rivera imported 1,200 customers and updated 40", {
      action: "contacts.imported", target_type: "contact", after: { imported: 1200, updated: 40 },
    }],
    ["Sam Rivera asked Maria Alvarez for $120.50", {
      action: "payments.request_sent", target_type: "payment_request", target_name: "Maria Alvarez",
      after: { amount_cents: 12_050, currency: "usd" },
    }],
    ["The plan is set to end on Jan 4, 2027", {
      action: "billing.cancellation_scheduled", target_type: "company",
      actor_user_id: null, actor_name: null,
      after: { current_period_end: Date.UTC(2027, 0, 4, 17) / 1000 },
    }],
    ["Loonext turned off the webhook to hooks.example.com", {
      action: "webhook.endpoint_disabled", target_type: "webhook_endpoint",
      actor_user_id: null, actor_name: null, after: { url: "https://hooks.example.com/a?key=1" },
    }],
    ["(415) 555-0100 was released", {
      action: "number.status_changed", target_type: "phone_number", target_name: "+14155550100",
      before: { status: "active" }, after: { status: "released" },
    }],
  ] satisfies [string, Partial<AuditSentenceRow>][])("%s", (sentence, overrides) => {
    expect(auditSentence(row(overrides), EN)).toBe(sentence);
  });

  it("says which way a setting went and what it is now", () => {
    const changed = (after: Record<string, unknown>) =>
      auditSentence(row({ action: "settings.changed", target_type: "company", after }), EN);

    expect(changed({ mctb_enabled: false })).toBe("Sam Rivera turned off the missed-call text-back");
    expect(changed({ away_enabled: true, away_message: "set", timezone: "America/Toronto" })).toBe(
      "Sam Rivera turned on the away reply and changed the away message and the time zone to America/Toronto",
    );
    expect(changed({ after_hours_calls: "voicemail" })).toBe(
      "Sam Rivera changed after-hours calls to go to voicemail",
    );
    expect(changed({ ring_seconds: 1 })).toBe("Sam Rivera changed how long phones ring to 1 second");
    expect(changed({ away_message: "cleared" })).toBe("Sam Rivera removed the away message");
    // The date saved with a caller ID name is not something anybody chose.
    expect(changed({ cnam_display_name: "RIVERA", cnam_submitted_at: "2026-07-20" })).toBe(
      "Sam Rivera changed the caller ID name to RIVERA",
    );
    expect(changed({ something_new: 1 })).toBe("Sam Rivera changed settings");
  });

  it("reads in French", () => {
    expect(
      auditSentence(row({ action: "member.deactivated", target_name: "Dana Lee" }), FR),
    ).toBe("Sam Rivera a retiré Dana Lee de l'espace de travail");
    expect(
      auditSentence(
        row({ action: "record.deleted", target_type: "voicemail", target_name: "Alice" }),
        FR,
      ),
    ).toBe("Sam Rivera a mis un message vocal d'Alice à la corbeille");
    expect(
      auditSentence(
        row({
          action: "settings.changed",
          after: { mctb_enabled: false, timezone: "America/Toronto" },
        }),
        FR,
      ),
    ).toBe(
      "Sam Rivera a désactivé le texto après un appel manqué et a modifié le fuseau horaire : America/Toronto",
    );
  });

  it("names a person without a profile name, and the system, without an id", () => {
    expect(auditSentence(row({ actor_name: "  " }), EN)).toBe("Someone left the workspace");
    expect(auditSentence(row({ actor_name: null }), FR)).toBe(
      "Quelqu'un a quitté l'espace de travail",
    );
    expect(
      auditSentence(row({ action: "workspace.reopened", actor_user_id: null, actor_name: null }), EN),
    ).toBe("Loonext reopened the workspace");
  });

  it("says something for a kind written by a newer deploy", () => {
    expect(auditSentence(row({ action: "robot.hired" }), EN)).toBe("Sam Rivera made a change");
  });

  it("always reads as a sentence, however little the row holds", () => {
    for (const action of EVERY_ACTION) {
      for (const reader of [EN, FR]) {
        for (const status of STATUSES) {
          const sentence = auditSentence(row({ action, before: null, after: { status } }), reader);
          expect(sentence, action).not.toMatch(/undefined|null|NaN|\{|\}| {2}| $/);
          expect(sentence.charAt(0), action).toBe(sentence.charAt(0).toUpperCase());
        }
      }
    }
  });
});
