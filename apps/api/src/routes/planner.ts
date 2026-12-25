import { companySettingDefault } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { tellBooked, upcomingBookings } from "../tasks/booking-alerts";
import { syncRemindersAfterWrite } from "../tasks/follow-ups";
import { dayMove, joinedPlans } from "../tasks/move-day";
import { bookingChanges, ownShifts, plannerWeek, savedWarning, undoBookings } from "../tasks/planner";
import { tellTimeOff } from "../tasks/time-off-alerts";
import { visitTexts } from "../tasks/visit-texts";
import { executionCtxOf, parseJsonBody, parseWith, unwrap } from "./core/http";
import type { StoredPlan } from "../tasks/dispatch";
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

const moveRequest = z.object({
  from: date,
  to: date.optional(),
  person: id.optional(),
  give_to: id.optional(),
}).refine((ask) => !ask.give_to || (ask.person && ask.person !== ask.give_to));

const openHours = z.object({ open: localTime, close: localTime }).nullable().optional();
const hoursRequest = range.extend({
  assignee_id: id,
  /** Null goes back to the workspace's hours. */
  hours: z.object({
    mon: openHours, tue: openHours, wed: openHours, thu: openHours, fri: openHours, sat: openHours, sun: openHours,
  }).nullable(),
});

const timeOffRequest = range.extend({
  assignee_id: id,
  from: date,
  to: date,
  /** Undo puts back what nobody has been told about. */
  undo: z.boolean().default(false),
}).refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86_400_000);
const timeOffGone = range.extend({ undo: z.enum(["true", "false"]).default("false") });

/** Bookings a request names outside the days it asks for, so moving one keeps what it holds and Undo can put it back. */
async function bookingsElsewhere(db: ReturnType<typeof getDb>, companyId: string, plan: StoredPlan, ids: string[]): Promise<StoredPlan["blocks"]> {
  const here = new Set(plan.blocks.map((block) => block.id));
  const missing = [...new Set(ids)].filter((bookingId) => !here.has(bookingId));
  if (missing.length === 0) return [];
  const rows = unwrap<Omit<StoredPlan["blocks"][number], "visit" | "address_confirmed">[]>(
    await db.from("task_schedule_blocks").select("id,task_id,assignee_id,starts_at,ends_at,locked")
      .eq("company_id", companyId).in("id", missing),
    "bookings in other weeks",
  );
  const open = new Set(plan.tasks.map((task) => task.id));
  return rows.filter((row) => open.has(row.task_id)).map((row) => ({ ...row, visit: false, address_confirmed: false }));
}

/** Runs once Undo can no longer be pressed. */
async function tellLater(c: Context<AppEnv>, name: string, tell: () => Promise<void>) {
  const report = (error: unknown) => reportHandledFailure(getEnv(c.env), name, error);
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(new Promise((resolve) => { setTimeout(resolve, ALERT_DELAY_MS); }).then(tell).catch(report));
  else await tell().catch(report);
}

export const plannerRoutes = new Hono<AppEnv>();

plannerRoutes.get("/planner", requireCapability("conversations.read"), async (c) => {
  const plan = await readPlan(c, parseWith(range, c.req.query()));
  return c.json(plannerWeek(plan, Date.now()));
});

/** Where a day's visits would land on another day or with another person. Saving it is a plain save of its answer. */
plannerRoutes.get("/planner/move", requireCapability("conversations.note"), async (c) => {
  const { from, to, person, give_to: giveTo } = parseWith(moveRequest, c.req.query());
  const now = Date.now();
  const day = await readPlan(c, { day: from, days: 1 });
  const { today } = plannerWeek(day, now);
  if (from < today || (to && to < today)) throw refusal("hours");
  if ([person, giveTo].some((asked) => asked && !day.members.some((member) => member.id === asked))) throw refusal("not_found");
  const plan = joinedPlans(day, await readPlan(c, { day: to ?? from, days: 14 }));
  return c.json(dayMove(plan, { from, to, person, giveTo }, now));
});

plannerRoutes.put("/planner/bookings", requireCapability("conversations.note"), async (c) => {
  const body = await parseJsonBody(c, saveRequest);
  const companyId = c.get("companyId");
  const env = getEnv(c.env);
  const db = getDb(env);
  // A finished task leaves the plan with its last booking, and Undo brings it back.
  const planned = await readPlan(c, { ...body, task: body.task ?? body.save[0]?.task_id });
  const listed = new Set(planned.tasks.map((task) => task.id));
  // Only so many tasks are read with a week, so any other one named here is read by itself.
  const others = await Promise.all([...new Set(body.save.map((entry) => entry.task_id))].filter((task) => !listed.has(task))
    .map((task) => readPlan(c, { day: body.day, days: 1, task })));
  const tasks = [...planned.tasks, ...others.flatMap((other) => other.tasks.filter((task) => !listed.has(task.id)))];
  const elsewhere = await bookingsElsewhere(db, companyId, { ...planned, tasks },
    [...body.save.flatMap((entry) => entry.id ?? []), ...body.remove]);
  const plan = { ...planned, tasks, blocks: [...planned.blocks, ...elsewhere] };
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

  await tellLater(c, "booking-alert", async () => {
    await tellBooked(env, db, {
      companyId, actorId: c.get("userId"), timezone: plan.timezone, before, tasks: booked,
      after: await upcomingBookings(db, companyId, taskIds),
    });
  });

  // Several customers at once were offered as one choice, so there is no single text to edit.
  const isOneTask = taskIds.length === 1;
  const shown = new Set(plan.days.map((day) => day.date));
  const [later] = body.save.map((entry) => entry.date).filter((day) => !shown.has(day)).toSorted();
  const [week, laterWeek] = await Promise.all([body, later && { ...body, day: later }]
    .map(async (days) => days ? [plannerWeek(await readPlan(c, days), Date.now())] : []));
  const saved = new Set(changes.map((change) => change.id));
  return c.json({
    week: week[0],
    warning: savedWarning(saved, [...week, ...laterWeek]),
    correction: (isOneTask && correction) || null,
    text: (isOneTask && text) || null,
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

/** Days somebody is away. Anybody says it for themselves, and an owner or an admin for everybody. */
plannerRoutes.post("/planner/time-off", requireCapability("conversations.read"), async (c) => {
  const body = await parseJsonBody(c, timeOffRequest);
  const env = getEnv(c.env);
  const db = getDb(env);
  const off = {
    companyId: c.get("companyId"), actorId: c.get("userId"), assigneeId: body.assignee_id, from: body.from, to: body.to,
  };
  const saved = unwrap<{ outcome: string; id: string; visits: number; first_visit: string | null }>(await db.rpc("api_time_off_add", {
    p_company_id: off.companyId, p_actor_id: off.actorId, p_worker_id: off.assigneeId, p_from: off.from, p_to: off.to,
  }), "save time off");
  if (saved.outcome !== "ok") throw refusal("assignee");
  if (!body.undo) await tellLater(c, "time-off-alert", () => tellTimeOff(env, db, off, saved.visits));
  return c.json({
    id: saved.id, visits: saved.visits, first_visit: saved.first_visit,
    week: plannerWeek(await readPlan(c, body), Date.now()),
  });
});

plannerRoutes.delete("/planner/time-off/:id", requireCapability("conversations.read"), async (c) => {
  const query = parseWith(timeOffGone, c.req.query());
  const env = getEnv(c.env);
  const db = getDb(env);
  const [companyId, actorId] = [c.get("companyId"), c.get("userId")];
  const gone = unwrap<{ outcome: string; assignee_id: string; from: string; to: string }>(await db.rpc("api_time_off_remove", {
    p_company_id: companyId, p_actor_id: actorId, p_id: parseWith(id, c.req.param("id")),
  }), "take back time off");
  if (gone.outcome !== "ok") throw refusal("time_off");
  const off = { companyId, actorId, assigneeId: gone.assignee_id, from: gone.from, to: gone.to };
  if (query.undo === "false") await tellLater(c, "time-off-alert", () => tellTimeOff(env, db, off, null));
  return c.json({ week: plannerWeek(await readPlan(c, query), Date.now()) });
});
