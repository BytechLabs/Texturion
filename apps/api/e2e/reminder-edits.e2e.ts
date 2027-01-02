/**
 * A reminder somebody changed, through the app's own route, the real planner
 * and the real database.
 *
 * The planner leaves out a reminder whose hour has passed, so what holds here
 * cannot be seen with a plan written by hand: one moved later than its planned
 * hour stays when the task changes, words saved while a new day waits for its
 * plan are not kept for that day, and one that went out is not planned again.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "../src/db";
import type { Env } from "../src/env";
import { syncTaskReminders } from "../src/messaging/appointment-reminders";
import { deleteCompaniesSql } from "./company-cleanup";
import { startHarness } from "./harness";
import type { Harness } from "./harness";

const OWNER = "d31c0913-0001-4001-8001-000000000001";
const COMPANY = "d31c0913-0002-4002-8002-000000000002";
const LINE = "d31c0913-0003-4003-8003-000000000003";
const CONTACT = "d31c0913-0004-4004-8004-000000000004";
const THREAD = "d31c0913-0005-4005-8005-000000000005";
const TIMED = "d31c0913-0006-4006-8006-000000000006";
const DAY = "d31c0913-0007-4007-8007-000000000007";
const HOUR = 3_600_000;

let h: Harness;
let token: string;

/** Two in the afternoon on the coast, three days from now. */
function visit(): Date {
  const at = new Date(Date.now() + 3 * 24 * HOUR);
  at.setUTCHours(22, 0, 0, 0);
  return at;
}

function cleanup(): void {
  h.sql(`
    ${deleteCompaniesSql([COMPANY])}
    delete from public.profiles where user_id = '${OWNER}';
    delete from auth.users where id = '${OWNER}';
  `);
}

interface Waiting {
  id: string;
  offset: number;
  status: string;
  body: string;
  sendAt: number;
  editedBy: string | null;
  visitAt: number | null;
  visitOn: string | null;
}

/** The reminders of a task, in the order they go. */
function reminders(task: string, statuses = "'pending', 'held'"): Waiting[] {
  const out = h
    .sql(
      `copy (select id, reminder_offset_minutes, status, replace(body, E'\\t', ' '), extract(epoch from send_at) * 1000, coalesce(edited_by::text, ''),
         coalesce((extract(epoch from advertised_due_at) * 1000)::text, ''), coalesce(advertised_due_on::text, '')
       from public.scheduled_messages where task_id = '${task}' and origin = 'reminder' and status in (${statuses}) order by send_at, id) to stdout;`,
    )
    .trim();
  if (out === "") return [];
  return out.split("\n").map((line) => {
    const [id = "", offset = "", status = "", body = "", sendAt = "", editedBy = "", visitAt = "", visitOn = ""] = line.split("\t");
    return {
      id,
      offset: Number(offset),
      status,
      body,
      sendAt: Math.round(Number(sendAt)),
      editedBy: editedBy === "" ? null : editedBy,
      visitAt: visitAt === "" ? null : Math.round(Number(visitAt)),
      visitOn: visitOn === "" ? null : visitOn,
    };
  });
}

const plan = (task: string, now?: Date) => syncTaskReminders(getDb(h.env as unknown as Env), { companyId: COMPANY, taskId: task, userId: OWNER, ...(now === undefined ? {} : { now }) });

const change = (id: string, body: Record<string, unknown>) => h.call("PATCH", `/v1/scheduled-messages/${id}`, { token, companyId: COMPANY, body });

beforeAll(async () => {
  h = await startHarness();
});

beforeEach(async () => {
  cleanup();
  h.sql(`
    ${h.seedUserSql(OWNER, `${h.runId}-owner@reminder-edits.test`, "Sample Owner")}

    insert into public.companies
      (id, name, owner_user_id, country, us_texting_enabled, requested_area_code,
       subscription_status, plan, current_period_start, current_period_end, aup_accepted_at)
    values ('${COMPANY}', 'Sample Plumbing', '${OWNER}', 'CA', false, '604',
      'active', 'starter', now(), now() + interval '30 days', now());
    insert into public.company_members (company_id, user_id, role) values ('${COMPANY}', '${OWNER}', 'owner');
    insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
    values ('${LINE}', '${COMPANY}', 'active', 'reminder-edits-${h.runId}', 'CA', '+16045550184');
    insert into public.contacts (id, company_id, phone_e164, name) values ('${CONTACT}', '${COMPANY}', '+16045550185', 'Sample Customer');
    insert into public.conversations (id, company_id, contact_id, phone_number_id, status)
    values ('${THREAD}', '${COMPANY}', '${CONTACT}', '${LINE}', 'open');

    delete from public.appointment_reminder_rules where company_id = '${COMPANY}';
    insert into public.appointment_reminder_rules (company_id, offset_minutes, body, created_by)
    values ('${COMPANY}', 1440, 'We are booked for tomorrow.', '${OWNER}'), ('${COMPANY}', 120, 'We are on our way in about two hours.', '${OWNER}');

    insert into public.tasks (id, company_id, conversation_id, title, visit_at, created_by_user_id)
    values ('${TIMED}', '${COMPANY}', '${THREAD}', 'Fix the tap', '${visit().toISOString()}', '${OWNER}');
    insert into public.tasks (id, company_id, conversation_id, title, due_on, created_by_user_id)
    values ('${DAY}', '${COMPANY}', '${THREAD}', 'Check the pump', (now() + interval '5 days')::date, '${OWNER}');
    update public.tasks set reminders_off = false where id in ('${TIMED}', '${DAY}');
  `);
  token = await h.token(OWNER);
});

afterAll(async () => {
  if (!h) return;
  try {
    cleanup();
  } finally {
    await h.close();
  }
});

describe("a reminder somebody changed", () => {
  it("stays when the task changes after its planned hour, where somebody moved it later", async () => {
    const at = visit();
    await plan(TIMED);
    const planned = reminders(TIMED);
    expect(planned.map((one) => [one.offset, one.sendAt, one.editedBy, one.visitAt])).toEqual([
      [1440, at.getTime() - 24 * HOUR, null, at.getTime()],
      [120, at.getTime() - 2 * HOUR, null, at.getTime()],
    ]);

    // Four hours later than planned, in their own words.
    const later = new Date(at.getTime() - 20 * HOUR);
    const saved = await change(planned[0]?.id ?? "", { body: "See you tomorrow. Please use the side gate.", send_at: later.toISOString() });
    expect(saved.status).toBe(200);

    // The planned hour has passed and theirs has not. The task changes, and the plan leaves the day before out.
    const passed = new Date(at.getTime() - 22 * HOUR);
    await plan(TIMED, passed);
    await plan(TIMED, passed);
    expect(reminders(TIMED).map((one) => [one.offset, one.body, one.sendAt, one.editedBy])).toEqual([
      [1440, "See you tomorrow. Please use the side gate.", later.getTime(), OWNER],
      [120, "We are on our way in about two hours.", at.getTime() - 2 * HOUR, null],
    ]);

    // A new title through the app, planned by the clock as it is.
    const renamed = await h.call("PATCH", `/v1/tasks/${TIMED}`, { token, companyId: COMPANY, body: { title: "Fix the tap and the valve" } });
    expect(renamed.status).toBe(200);
    expect(reminders(TIMED).map((one) => [one.offset, one.body, one.sendAt])).toEqual([
      [1440, "See you tomorrow. Please use the side gate.", later.getTime()],
      [120, "We are on our way in about two hours.", at.getTime() - 2 * HOUR],
    ]);

    // The workspace stops reminding a day before: theirs goes with the rule.
    h.sql(`update public.appointment_reminder_rules set enabled = false where company_id = '${COMPANY}' and offset_minutes = 1440;`);
    await plan(TIMED, passed);
    expect(reminders(TIMED).map((one) => one.offset)).toEqual([120]);
  });

  it("is not kept for a new day where the words were saved while that day waited for its plan", async () => {
    await plan(DAY);
    const [planned] = reminders(DAY);
    expect(planned).toBeDefined();
    expect(planned?.visitOn).not.toBeNull();
    const words = planned?.body;

    // The day moves the way a change to many tasks moves it: the plan for it waits its turn.
    h.sql(`update public.tasks set due_on = due_on + 2 where id = '${DAY}';`);
    const saved = await change(planned?.id ?? "", { body: "See you that day. Please move your car." });
    expect(saved.status).toBe(200);
    const [between] = reminders(DAY);
    // Still about the day it was planned for.
    expect([between?.body, between?.editedBy, between?.visitOn]).toEqual(["See you that day. Please move your car.", OWNER, planned?.visitOn]);

    await plan(DAY);
    const after = reminders(DAY);
    expect(after).toHaveLength(1);
    expect([after[0]?.body, after[0]?.editedBy]).toEqual([words, null]);
    expect(after[0]?.visitOn).not.toBe(planned?.visitOn);
    expect(after[0]?.sendAt).not.toBe(planned?.sendAt);
  });

  it("is not planned a second time for a visit it already went out for", async () => {
    await plan(TIMED);
    const [dayBefore] = reminders(TIMED);
    // Sent three days early with Send now, then gone with the next run. At night the app asks first, whenever this runs.
    const now = await change(dayBefore?.id ?? "", { send_now: true, quiet_hours_confirmed: true });
    expect(now.status).toBe(200);
    h.sql(`update public.scheduled_messages set status = 'sent', updated_at = now() where id = '${dayBefore?.id}';`);

    const renamed = await h.call("PATCH", `/v1/tasks/${TIMED}`, { token, companyId: COMPANY, body: { title: "Fix the tap and the valve" } });
    expect(renamed.status).toBe(200);
    await plan(TIMED);
    expect(reminders(TIMED).map((one) => one.offset)).toEqual([120]);
    expect(reminders(TIMED, "'sent'").map((one) => one.id)).toEqual([dayBefore?.id]);

    // Another time is another visit, and is told about again.
    const moved = new Date(visit().getTime() + 24 * HOUR);
    h.sql(`update public.tasks set visit_at = '${moved.toISOString()}' where id = '${TIMED}';`);
    await plan(TIMED);
    expect(reminders(TIMED).map((one) => [one.offset, one.visitAt])).toEqual([
      [1440, moved.getTime()],
      [120, moved.getTime()],
    ]);
  });
});
