import { companySettingDefault } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { tellBooked, upcomingBookings } from "../tasks/booking-alerts";
import { syncRemindersAfterWrite } from "../tasks/follow-ups";
import { bookingChanges, ownShifts, plannerWeek, undoBookings } from "../tasks/planner";
import { visitTexts } from "../tasks/visit-texts";
import { executionCtxOf, parseJsonBody, parseWith, unwrap } from "./core/http";
import { date, localTime, PUBLISH_ISSUES, range, readPlan, refusal } from "./dispatch";

/** Long enough for Undo in the app (5 seconds) to land before anybody is told. */
const ALERT_DELAY_MS = 8000;

const id = z.uuid();
const booking = z.object({
  id: id.optional(),
  task_id: id,
  /** Nobody yet when it's missing: the phones leave empty values out. */
  assignee_id: id.nullable().default(null),
  date,
  start: localTime,
  end: localTime,
});
const saveRequest = range.extend({
  save: z.array(booking).max(200).default([]),
  remove: z.array(id).max(200).default([]),
  /** Who was on each task before, sent back by Undo. */
  assignees: z.array(z.object({ task_id: id, assignee_ids: z.array(id).max(10) })).max(200).default([]),
  /** Whether the customer of each task gets texts about its visits. */
  reminders: z.array(z.object({ task_id: id, on: z.boolean() })).max(200).default([]),
  /** Tasks whose customer is told about the visit booked here. */
  texts: z.array(id).max(200).default([]),
});

/** The text telling a customer their visit changed. It waits 10 minutes, so it can be edited or stopped. */
interface BookingCorrection {
  id: string;
  body: string;
  recipient: string | null;
}

interface SavedBookings {
  outcome: string;
  correction?: BookingCorrection | null;
  /** The customer who will be told they are booked. */
  text?: { recipient: string | null; send_at: string } | null;
  /** Tasks whose customer would have been told, before this change. */
  stopped_texts?: string[];
}

const openHours = z.object({ open: localTime, close: localTime }).nullable().optional();
const hoursRequest = range.extend({
  assignee_id: id,
  /** Null goes back to the workspace's hours. */
  hours: z.object({
    mon: openHours, tue: openHours, wed: openHours, thu: openHours, fri: openHours, sat: openHours, sun: openHours,
  }).nullable(),
});

export const plannerRoutes = new Hono<AppEnv>();

plannerRoutes.get("/planner", requireCapability("conversations.read"), async (c) => {
  const plan = await readPlan(c, parseWith(range, c.req.query()));
  return c.json(plannerWeek(plan, Date.now()));
});

plannerRoutes.put("/planner/bookings", requireCapability("conversations.note"), async (c) => {
  const body = await parseJsonBody(c, saveRequest);
  const companyId = c.get("companyId");
  const env = getEnv(c.env);
  const db = getDb(env);
  // A finished task leaves the plan with its last booking, and Undo brings it back.
  const plan = await readPlan(c, { ...body, task: body.task ?? body.save[0]?.task_id });
  const known = new Set(plan.tasks.map((task) => task.id));
  if (body.save.some((entry) => !known.has(entry.task_id))) throw refusal("not_found");
  const changes = bookingChanges(plan, body.save, body.remove);
  if (!changes) throw refusal("duration");

  const taskIds = [...new Set(changes.map((change) => change.task_id))];
  const [before, texts, crews] = await Promise.all([
    upcomingBookings(db, companyId, taskIds),
    visitTexts(db, companyId, plan.tasks.filter((task) => taskIds.includes(task.id) && body.texts.includes(task.id))),
    db.from("task_assignees").select("task_id,user_id").eq("company_id", companyId)
      .in("task_id", taskIds).order("added_at")
      .then((result) => unwrap<{ task_id: string; user_id: string }[]>(result, "people on booked tasks")),
  ]);
  const { outcome, correction, text, stopped_texts } = unwrap<SavedBookings>(await db.rpc("api_planner_save", {
    p_company_id: companyId, p_actor_id: c.get("userId"), p_blocks: changes, p_crews: body.assignees,
    p_reminders: body.reminders, p_texts: texts,
  }), "save bookings");
  if (Object.hasOwn(PUBLISH_ISSUES, outcome)) throw refusal(outcome as keyof typeof PUBLISH_ISSUES);
  if (outcome !== "ok") throw new Error("Unexpected booking outcome.");

  const booked = plan.tasks.filter((task) => taskIds.includes(task.id));
  await Promise.all(booked.filter((task) => task.conversation_id).map((task) =>
    syncRemindersAfterWrite(c, { companyId, userId: c.get("userId"), taskId: task.id })));

  const tell = async () => {
    await tellBooked(env, db, {
      companyId, actorId: c.get("userId"), timezone: plan.timezone, before, tasks: booked,
      after: await upcomingBookings(db, companyId, taskIds),
    });
  };
  const report = (error: unknown) => reportHandledFailure(env, "booking-alert", error);
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(new Promise((resolve) => { setTimeout(resolve, ALERT_DELAY_MS); }).then(tell).catch(report));
  else await tell().catch(report);

  return c.json({
    week: plannerWeek(await readPlan(c, body), Date.now()),
    correction: correction ?? null,
    text: text ?? null,
    undo: {
      ...undoBookings(plan, changes),
      assignees: taskIds.map((task_id) => ({
        task_id, assignee_ids: crews.filter((crew) => crew.task_id === task_id).map((crew) => crew.user_id),
      })),
      reminders: booked.flatMap(({ id: task_id, customer_text }) => customer_text ? [{ task_id, on: customer_text.on }] : []),
      texts: stopped_texts ?? [],
    },
  });
});

plannerRoutes.put("/planner/hours", requireCapability("settings.manage"), async (c) => {
  const body = await parseJsonBody(c, hoursRequest);
  const plan = await readPlan(c, body);
  const member = plan.members.find((candidate) => candidate.id === body.assignee_id);
  if (!member) throw refusal("not_found");
  if (Object.values(body.hours ?? {}).some((day) => day && day.open >= day.close)) throw refusal("shift");
  const saved = unwrap<string>(await getDb(getEnv(c.env)).rpc("api_planner_set_hours", {
    p_company_id: c.get("companyId"), p_actor_id: c.get("userId"), p_worker_id: body.assignee_id,
    p_shifts: body.hours ? ownShifts(body.hours, plan.business_hours ?? companySettingDefault("business_hours"), member.shifts ?? {}) : {},
  }), "save working hours");
  if (saved !== "ok") throw refusal("not_found");
  return c.json(plannerWeek(await readPlan(c, body), Date.now()));
});
