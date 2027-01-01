/**
 * #722 phase 4: every machine's transitions are recorded.
 *
 * Two things are pinned per machine:
 *
 *   capture   the trigger(s) that send one PostHog `state_transition` event when
 *             the state changes. Checked by parsing the migrations for that
 *             trigger name on that table.
 *   activity  where a person sees the move: a record_activity kind (#714), an
 *             audit_log action (#231) with the file that writes it, or `none`
 *             with the reason a row would be noise.
 *
 * It also checks the generated edge lists inside the migrations against the
 * definitions, so `expected` cannot drift from them.
 *
 * A machine with no row, a trigger that is not in the migrations, a kind that
 * record_activity does not accept, or a file that no longer names its action
 * fails. The suite reports how many machines it checked and fails on zero.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readDbVocabulary } from "./db-vocabulary";
import { migrationText } from "./migration-text";
import { ALL_MACHINES } from "./index";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
type Activity =
  | { recordActivity: string }
  /** Written by this file, or by a trigger when no file is named. */
  | { auditLog: string; file?: string }
  | { none: string };

interface Row {
  /** `trigger` on `table`; both are looked up in the migrations. */
  capture: readonly { table: string; trigger: string }[];
  activity: Activity;
}

const entered = (id: string, table: string) => ({ table, trigger: `state_entered_${id}` });
const changed = (id: string, table: string) => ({ table, trigger: `state_transition_${id}` });
const both = (id: string, table: string) => [changed(id, table), entered(id, table)];

const BY_TRIGGER = (action: string): Activity => ({ auditLog: action });

const NOISE = "high-volume internal pipeline: a row per pass would bury the timeline, PostHog is the record";

const ROSTER: Record<string, Row> = {
  call: { capture: both("call", "calls"), activity: { recordActivity: "call" } },
  call_leg: {
    capture: both("call_leg", "call_member_legs"),
    activity: { none: `${NOISE}; one row per member per ring, and the call's own row carries the outcome` },
  },
  scheduled_message: { capture: both("scheduled_message", "scheduled_messages"), activity: { recordActivity: "scheduled_sent" } },
  calendar_connection: {
    capture: both("calendar_connection", "calendar_connections"),
    activity: BY_TRIGGER("calendar.connection_status_changed"),
  },
  calendar_outbox: {
    capture: both("calendar_outbox", "calendar_outbox"),
    activity: { none: `${NOISE}; a queue row per calendar write` },
  },
  calendar_reminder_replan: {
    capture: both("calendar_reminder_replan", "calendar_reminder_replans"),
    activity: { none: `${NOISE}; a queue row per reminder re-plan` },
  },
  calendar_link: {
    capture: both("calendar_link", "task_calendar_links"),
    activity: { none: "a sync detail of the task's calendar event, which the task's own history already shows; PostHog answers why a link is stuck" },
  },
  calendar_push_subscription: {
    capture: both("calendar_push_subscription", "webhook_subscriptions"),
    activity: { none: `${NOISE}; provider watch channels renew on a timer` },
  },
  webhook_delivery: {
    capture: both("webhook_delivery", "webhook_deliveries"),
    activity: { none: `${NOISE}; a row per delivery attempt` },
  },
  subscription: {
    capture: both("subscription", "companies"),
    activity: BY_TRIGGER("billing.subscription_status_changed"),
  },
  conversation: { capture: both("conversation", "conversations"), activity: { recordActivity: "edited" } },
  conversation_visibility: { capture: both("conversation_visibility", "conversations"), activity: { recordActivity: "deleted" } },
  message: {
    capture: both("message", "messages"),
    activity: { none: "delivery status of every text; the text itself is already text_in or text_out on the record and a delivery row per text is noise" },
  },
  registration: { capture: both("registration", "messaging_registrations"), activity: BY_TRIGGER("registration.status_changed") },
  number_health: {
    capture: both("number_health", "number_health"),
    activity: { none: `${NOISE}; reassessed on a schedule for every number` },
  },
  payment_request: {
    capture: both("payment_request", "payment_requests"),
    activity: BY_TRIGGER("payments.request_status_changed"),
  },
  phone_number: { capture: both("phone_number", "phone_numbers"), activity: BY_TRIGGER("number.status_changed") },
  port: {
    capture: [...both("port", "port_requests"), ...both("port", "phone_numbers")],
    activity: BY_TRIGGER("port.status_changed"),
  },
  port_messaging: {
    capture: both("port_messaging", "port_requests"),
    activity: { none: "a sub-step the port itself surfaces; its port.status_changed row is the owner-facing record and the messaging step is one PostHog query" },
  },
  quote: { capture: both("quote", "quotes"), activity: BY_TRIGGER("quote.status_changed") },
  text_enablement: { capture: both("text_enablement", "text_enablement_orders"), activity: BY_TRIGGER("text_enablement.status_changed") },
  data_export: { capture: both("data_export", "data_exports"), activity: BY_TRIGGER("data_export.status_changed") },
  consent: { capture: [entered("consent", "contact_consent_events")], activity: { recordActivity: "opted_out" } },
  geocode: {
    capture: [...both("geocode", "contacts"), ...both("geocode", "tasks")],
    activity: { none: `${NOISE}; a lookup per address edit` },
  },
  billing_dispute: { capture: both("billing_dispute", "billing_disputes"), activity: BY_TRIGGER("billing.dispute_status_changed") },
  task: {
    capture: [...both("task", "tasks"), changed("task_via_message", "messages")],
    activity: { recordActivity: "completed" },
  },
  invite: {
    capture: both("invite", "invites"),
    activity: { auditLog: "member.invited", file: "apps/api/src/routes/team.ts" },
  },
  workspace: {
    capture: both("workspace", "companies"),
    activity: { auditLog: "workspace.closed", file: "apps/api/src/routes/workspace-closure.ts" },
  },
};

/** `trigger@table` for every `create trigger` in the migrations. */
const triggers = new Set<string>();
for (const m of migrationText().matchAll(/create trigger\s+(\w+)\s+after\s+(?:update of [\w, ]+|insert)\s+on\s+public\.(\w+)/gi)) {
  triggers.add(`${m[1]}@${m[2]}`);
}

const activityKinds = new Set(readDbVocabulary().checks.get("record_activity.kind")?.values);

describe("every machine's transitions are recorded (#722 phase 4)", () => {
  it("has a row for every machine and no row for a machine that is gone", () => {
    const ids = ALL_MACHINES.map((m) => m.id).toSorted();
    expect(Object.keys(ROSTER).toSorted()).toEqual(ids);
  });

  it("names a capture trigger that the migrations create, on every table a machine reads", () => {
    let checked = 0;
    for (const machine of ALL_MACHINES) {
      const row = ROSTER[machine.id];
      expect(row.capture.length, `${machine.id} names no capture trigger`).toBeGreaterThan(0);
      for (const { table, trigger } of row.capture) {
        expect(triggers.has(`${trigger}@${table}`), `${machine.id}: ${trigger} on ${table} is not in the migrations`).toBe(true);
      }
      const tables = new Set(row.capture.map((c) => c.table));
      for (const { table } of machine.db.columns) {
        expect(tables.has(table), `${machine.id} reads ${table} and nothing captures it`).toBe(true);
      }
      checked += 1;
    }
    console.log(`transition-records: ${checked} machines have a capture trigger`);
    expect(checked).toBeGreaterThan(0);
  });

  it("names where a person sees each move, or says why not", () => {
    const records = ALL_MACHINES.map((machine) => ({ id: machine.id, activity: ROSTER[machine.id].activity }));
    const recorded = records.filter(({ activity }) => !("none" in activity)).length;
    const none = records.filter(({ activity }) => "none" in activity).length;
    for (const { id, activity } of records) {
      if (!("recordActivity" in activity)) continue;
      expect(activityKinds.has(activity.recordActivity), `${id}: record_activity has no kind ${activity.recordActivity}`).toBe(true);
    }
    for (const { id, activity } of records) {
      if (!("auditLog" in activity)) continue;
      const path = activity.file ? join(ROOT, activity.file) : null;
      expect(path === null || existsSync(path), `${id}: ${activity.file} does not exist`).toBe(true);
      const text = path ? readFileSync(path, "utf8") : migrationText();
      expect(
        text.includes(`"${activity.auditLog}"`) || text.includes(`'${activity.auditLog}'`),
        `${id}: ${activity.file ?? "no trigger"} does not write ${activity.auditLog}`,
      ).toBe(true);
    }
    for (const { id, activity } of records) {
      if (!("none" in activity)) continue;
      expect(activity.none.length, `${id}: a none needs a reason`).toBeGreaterThan(20);
    }
    console.log(`transition-records: ${recorded} machines leave an activity row, ${none} are PostHog only`);
    expect(recorded + none).toBe(ALL_MACHINES.length);
    expect(recorded).toBeGreaterThan(0);
  });

  it("keeps the generated edge list equal to the definitions", () => {
    const sql = migrationText();
    const ends = [...sql.matchAll(/\) e\(machine, from_state, to_state\)/g)].map((m) => m.index);
    expect(ends.length, "the edge lists are missing from the migrations").toBeGreaterThan(0);
    const inMigration = new Set(ends.flatMap((end) =>
      [...sql.slice(sql.lastIndexOf("from (values", end), end).matchAll(/\('(\w+)', (null::text|'[\w-]+'), '([\w-]+)'\)/g)].map(
        (m) => `${m[1]}|${m[2] === "null::text" ? "" : m[2].slice(1, -1)}|${m[3]}`,
      )));
    const fromDefinitions = new Set<string>();
    for (const machine of ALL_MACHINES) {
      for (const to of machine.initial) fromDefinitions.add(`${machine.id}||${to}`);
      for (const [from, tos] of Object.entries(machine.transitions) as [string, readonly string[]][]) {
        for (const to of tos) fromDefinitions.add(`${machine.id}|${from}|${to}`);
      }
    }
    expect(fromDefinitions.size).toBeGreaterThan(0);
    expect([...inMigration].toSorted()).toEqual([...fromDefinitions].toSorted());
  });

  it("registers its suite with the SQL runner", () => {
    expect(existsSync(join(ROOT, "supabase", "tests", "state_transition_capture.test.sql"))).toBe(true);
    expect(readFileSync(join(ROOT, "scripts", "db-test-all.mjs"), "utf8")).toContain('"state_transition_capture"');
  });
});
