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
import { fillWeek } from "../tasks/fill-week";
import { dayLater, dayMove, joinedPlans, mayExpectThem } from "../tasks/move-day";
import type { Promised } from "../tasks/move-day";
import { promisedArrival } from "../tasks/on-my-way";
import { bookingChanges, ownShifts, plannerWeek, savedWarning, undoBookings } from "../tasks/planner";
import type { PlannerWeek } from "../tasks/planner";
import { tellTimeOff } from "../tasks/time-off-alerts";
import { visitTexts } from "../tasks/visit-texts";
import { executionCtxOf, parseJsonBody, parseWith, unwrap } from "./core/http";
import type { OnCallShift, OpenOffer, StoredPlan } from "../tasks/dispatch";
import { textOffers } from "../messaging/offers";
import type { StoredOffer } from "../messaging/offers";
import { date, localTime, PUBLISH_ISSUES, range, readPlan, refusal } from "./dispatch";

/** Long enough for Undo in the app (5 seconds) to land before anybody is told. */
const ALERT_DELAY_MS = 8000;
/** An Undo saved closer to the alert than this may be too late for it. */
const UNDO_MARGIN_MS = 500;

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
export const saveRequest = range.extend({
  save: z.array(booking).max(200).default([]),
  remove: z.array(id).max(200).default([]),
  /** Who was on each task before, sent back by Undo. */
  assignees: z.array(z.object({ task_id: id, assignee_ids: z.array(id).max(10) })).max(200).default([]),
  /** Whether the customer of each task gets texts about its visits. */
  reminders: z.array(z.object({ task_id: id, on: z.boolean() })).max(200).default([]),
  /** Tasks to offer their customer a text for, about the visit booked here. Nothing goes until somebody sends it. */
  texts: z.array(id).max(200).default([]),
  /** The text says that somebody runs late. */
  late: z.boolean().default(false),
  /** Do the same to the visits after this one, for a task that repeats. */
  later: z.boolean().default(false),
  /** What each repeat said before, sent back by Undo. */
  series: z.array(z.object({
    id,
    visits: z.array(z.object({
      day: z.int().min(-4000).max(4000), start: z.string().regex(/^\d\d:\d\d:\d\d$/), minutes: z.int().min(5).max(720),
      assignee_id: id.nullable().default(null), locked: z.boolean(), visit: z.boolean(), off_hours: z.boolean().nullable().default(null),
    })).max(200).nullable().default(null),
    assignee_ids: z.array(id).max(10),
  })).max(200).default([]),
  /** When the change was saved that this one undoes. */
  saved_at: z.iso.datetime().optional(),
  /** Make this task repeat from these visits. Undo sends it without a unit, with the due day the task had. */
  repeat: z.object({
    task_id: id, unit: z.enum(["day", "week", "month", "year"]).optional(), every: z.number().int().min(1).max(365).default(1),
    due_on: date.nullish(), due_at: z.iso.datetime({ offset: true }).nullish(),
  }).optional(),
});

interface SavedBookings {
  outcome: string;
  /** What each repeat said before this changed it. */
  series?: z.infer<typeof saveRequest>["series"];
  /** Texts to customers that somebody may now send. */
  offers?: StoredOffer[];
  /** Tasks with such a text nobody had answered, before this change dropped it. */
  stopped_texts?: string[];
  /** Every time the task repeats is now booked like this. */
  repeated?: boolean;
  /** Set when this made the task repeat: what Undo sends back. */
  repeat_undo?: { task_id: string; due_on: string | null; due_at: string | null };
  /** What that did to the ones already there. */
  later?: {
    tasks: { id: string; title: string; conversation_id: string | null; assignee_ids: string[] }[];
    removed: Omit<StoredPlan["blocks"][number], "visit" | "address_confirmed">[];
    added: string[];
  };
}

const moveRequest = z.object({
  from: date,
  to: date.optional(),
  person: id.optional(),
  give_to: id.optional(),
  /** Bookings whose visits stay where they are. */
  keep: z.string().transform((ids) => ids.split(",")).pipe(z.array(id).max(200)).optional(),
}).refine((ask) => !ask.give_to || (ask.person && ask.person !== ask.give_to));

const lateRequest = z.object({
  /** Whose visits of today. */
  person: id,
  /** By how many minutes. */
  by: z.coerce.number().int().multipleOf(15).min(15).max(480),
});

const fillRequest = z.object({
  from: date,
  /** Who the tasks nobody is on go to. */
  people: z.string().transform((ids) => ids.split(",")).pipe(z.array(id).min(1).max(50)).optional(),
  /** Whether jobs that ran for days go on as they were. An app that can't show one task on several days leaves it out. */
  carry: z.enum(["true", "false"]).default("false"),
});

const openHours = z.object({ open: localTime, close: localTime }).nullable().optional();
export const hoursRequest = range.extend({
  assignee_id: id,
  /** Null goes back to the workspace's hours. */
  hours: z.object({
    mon: openHours, tue: openHours, wed: openHours, thu: openHours, fri: openHours, sat: openHours, sun: openHours,
  }).nullable(),
});

export const timeOffRequest = range.extend({
  assignee_id: id,
  from: date,
  to: date,
  /** Undo puts back what nobody has been told about. */
  undo: z.boolean().default(false),
}).refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86_400_000);
export const timeOffGone = range.extend({ undo: z.enum(["true", "false"]).default("false") });

type SavedBlock = NonNullable<SavedBookings["later"]>["removed"][number];

const shiftDay = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);

const asPlanned = (row: SavedBlock): StoredPlan["blocks"][number] => ({ ...row, visit: false, address_confirmed: false });

/** The plan with what customers were offered, for everything that shows a week or fills one. */
async function readWeek(c: Context<AppEnv>, args: z.output<typeof range>): Promise<StoredPlan> {
  const [plan, offers] = await Promise.all([readPlan(c, args), getDb(getEnv(c.env)).rpc("api_visit_offers", {
    p_company_id: c.get("companyId"), p_task_id: null, p_conversation_id: null,
  })]);
  return { ...plan, offers: unwrap<OpenOffer[]>(offers, "offered times") };
}

/** A week as the Planner shows it, with who is on call. */
async function shownWeek(c: Context<AppEnv>, args: z.output<typeof range>): Promise<PlannerWeek> {
  const [plan, rota] = await Promise.all([readWeek(c, args), getDb(getEnv(c.env)).rpc("api_on_call_rota", {
    // Early enough for the first day in every time zone.
    p_company_id: c.get("companyId"), p_at: `${shiftDay(args.day, -1)}T00:00:00Z`,
  })]);
  return plannerWeek({ ...plan, on_call: unwrap<OnCallShift[]>(rota, "on-call shifts") }, Date.now());
}

/** Bookings a request names outside the days it asks for, so moving one keeps what it holds and Undo can put it back. */
async function bookingsElsewhere(db: ReturnType<typeof getDb>, companyId: string, blocks: StoredPlan["blocks"], ids: string[]): Promise<StoredPlan["blocks"]> {
  const here = new Set(blocks.map((block) => block.id));
  const missing = [...new Set(ids)].filter((bookingId) => !here.has(bookingId));
  if (missing.length === 0) return [];
  const rows = unwrap<SavedBlock[]>(
    await db.from("task_schedule_blocks").select("id,task_id,assignee_id,starts_at,ends_at,locked")
      .eq("company_id", companyId).in("id", missing),
    "bookings in other weeks",
  );
  return rows.map((row) => asPlanned(row));
}

type Changes = NonNullable<ReturnType<typeof bookingChanges>>;

/**
 * The visits that are there already: the same person on the same task at the same time.
 * Somebody presses Book again when the answer got lost on the way, and that is no second visit.
 */
async function bookedAlready(
  db: ReturnType<typeof getDb>, companyId: string, changes: Changes, known: ReadonlySet<string>,
): Promise<Map<string, string>> {
  const added = changes.flatMap((change) => change.remove || known.has(change.id) ? [] : [change]);
  if (added.length === 0) return new Map();
  const there = unwrap<SavedBlock[]>(
    await db.from("task_schedule_blocks").select("id,task_id,assignee_id,starts_at,ends_at,locked").eq("company_id", companyId)
      .in("task_id", [...new Set(added.map((change) => change.task_id))])
      .in("starts_at", [...new Set(added.map((change) => change.starts_at))]),
    "visits already booked",
  );
  const changing = new Set(changes.map((change) => change.id));
  const same = (block: SavedBlock, change: (typeof added)[number]) => block.task_id === change.task_id &&
    block.assignee_id === change.assignee_id && Date.parse(block.starts_at) === Date.parse(change.starts_at) &&
    Date.parse(block.ends_at) === Date.parse(change.ends_at);
  return new Map(added.flatMap((change) => {
    const twin = there.find((block) => !changing.has(block.id) && same(block, change));
    return twin ? [[change.id, twin.id]] : [];
  }));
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
  return c.json(await shownWeek(c, parseWith(range, c.req.query())));
});

/** Where a day's visits would land on another day or with another person. Saving it is a plain save of its answer. */
plannerRoutes.get("/planner/move", requireCapability("conversations.note"), async (c) => {
  const { from, to, person, give_to: giveTo, keep } = parseWith(moveRequest, c.req.query());
  const now = Date.now();
  // The two weeks on screen, to say which of their days are full, and two weeks from the first day to try.
  const monday = shiftDay(from, -((new Date(from).getUTCDay() + 6) % 7));
  const [shown, following] = await Promise.all([readWeek(c, { day: monday, days: 14 }), readPlan(c, { day: to ?? from, days: 14 })]);
  const { today } = plannerWeek(shown, now);
  if (from < today || (to && to < today)) throw refusal("hours");
  if ([person, giveTo].some((asked) => asked && !shown.members.some((member) => member.id === asked))) throw refusal("not_found");
  const plan = joinedPlans(shown, following);
  return c.json(dayMove(plan, { from, to, person, giveTo, keep }, now));
});

/** Where the visits somebody still has today land when they run late. Saving it is a plain save of its answer. */
plannerRoutes.get("/planner/late", requireCapability("conversations.note"), async (c) => {
  const { person, by } = parseWith(lateRequest, c.req.query());
  const now = Date.now();
  // Today is yesterday or tomorrow in some places, compared with the server.
  const plan = await readWeek(c, { day: shiftDay(new Date(now).toISOString().slice(0, 10), -1), days: 4 });
  if (!plan.members.some((member) => member.id === person)) throw refusal("not_found");
  const late = { date: plannerWeek(plan, now).today, person };
  const db = getDb(getEnv(c.env));
  const promised = new Map<string, Promised>();
  await Promise.all(mayExpectThem(plan, late, now).map(async (conversation) => {
    const told = await promisedArrival(db, c.get("companyId"), conversation, now);
    if (told) promised.set(conversation, told);
  }));
  return c.json(dayLater(plan, { ...late, minutes: by, promised }, now));
});

/** A day, a time and somebody for every task still to book. Saving it is a plain save of its answer. */
plannerRoutes.get("/planner/fill", requireCapability("conversations.note"), async (c) => {
  const { from, people, carry } = parseWith(fillRequest, c.req.query());
  const now = Date.now();
  const [before, plan] = await Promise.all([
    readPlan(c, { day: shiftDay(from, -14), days: 14 }), readWeek(c, { day: from, days: 14 }),
  ]);
  if (from < plannerWeek(plan, now).today) throw refusal("hours");
  if (people?.some((asked) => !plan.members.some((member) => member.id === asked))) throw refusal("not_found");
  return c.json(fillWeek(plan, before.blocks, people, now, carry === "true"));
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
  const elsewhere = await bookingsElsewhere(db, companyId, planned.blocks,
    [...body.save.flatMap((entry) => entry.id ?? []), ...body.remove]);
  const named = new Set([...body.save, ...elsewhere].map((entry) => entry.task_id));
  const others = await Promise.all([...named].filter((task) => !listed.has(task))
    .map(async (task) => {
      const other = await readPlan(c, { day: body.day, days: 1, task });
      return other.tasks.filter((entry) => entry.id === task);
    }));
  const tasks = [...planned.tasks, ...others.flat()];
  const known = new Set(tasks.map((task) => task.id));
  const plan = { ...planned, tasks, blocks: [...planned.blocks, ...elsewhere.filter((block) => known.has(block.task_id))] };
  if (body.save.some((entry) => !known.has(entry.task_id))) throw refusal("not_found");
  const asked = bookingChanges(plan, body.save, body.remove);
  if (!asked) throw refusal("duration");
  const twins = await bookedAlready(db, companyId, asked, new Set(plan.blocks.map((block) => block.id)));
  const changes = asked.map((change) => ({ ...change, id: twins.get(change.id) ?? change.id }));

  const taskIds = [...new Set(changes.map((change) => change.task_id))];
  // Undo asks nothing that wasn't being asked before.
  const isUndo = body.saved_at !== undefined;
  const quiet = isUndo ? taskIds.filter((task) => !body.texts.includes(task)).map((task_id) => ({ task_id, off: true })) : [];
  const [before, texts, crews] = await Promise.all([
    upcomingBookings(db, companyId, taskIds),
    visitTexts(db, companyId, plan.tasks.filter((task) => taskIds.includes(task.id) && body.texts.includes(task.id)), body.late),
    db.from("task_assignees").select("task_id,user_id").eq("company_id", companyId)
      .in("task_id", taskIds).order("added_at")
      .then((result) => unwrap<{ task_id: string; user_id: string }[]>(result, "people on booked tasks")),
  ]);
  if (body.repeat && !known.has(body.repeat.task_id)) throw refusal("not_found");
  const saving = {
    p_company_id: companyId, p_actor_id: c.get("userId"), p_blocks: changes, p_crews: body.assignees,
    p_reminders: body.reminders, p_texts: [...texts, ...quiet],
  };
  const {
    outcome, offers, stopped_texts, repeated = false, repeat_undo, series = [], later: after = { tasks: [], removed: [], added: [] },
  } = unwrap<SavedBookings>(await (body.repeat
    ? db.rpc("api_planner_save_with_repeat", { ...saving, p_later: body.later, p_repeat: body.repeat })
    : db.rpc("api_planner_save_repeating", { ...saving, p_later: body.later, p_series: body.series })), "save bookings");
  if (Object.hasOwn(PUBLISH_ISSUES, outcome)) throw refusal(outcome as keyof typeof PUBLISH_ISSUES);
  if (outcome !== "ok") throw new Error("Unexpected booking outcome.");

  const booked = plan.tasks.filter((task) => taskIds.includes(task.id));
  const touched = [...booked, ...after.tasks];
  await Promise.all(touched.filter((task) => task.conversation_id).map((task) =>
    syncRemindersAfterWrite(c, { companyId, userId: c.get("userId"), taskId: task.id })));

  const now = Date.now();
  const beforeToo = after.removed.flatMap((block) =>
    block.assignee_id && Date.parse(block.ends_at) > now ? [{ ...block, assignee_id: block.assignee_id }] : []);
  // Undone before anybody was told: the alert that still waits finds everything as it was, and says nothing.
  const isUnsaid = body.saved_at !== undefined && now - Date.parse(body.saved_at) < ALERT_DELAY_MS - UNDO_MARGIN_MS;
  if (!isUnsaid) {
    await tellLater(c, "booking-alert", async () => {
      await tellBooked(env, db, {
        companyId, actorId: c.get("userId"), timezone: plan.timezone, before: [...before, ...beforeToo], tasks: touched,
        after: await upcomingBookings(db, companyId, touched.map((task) => task.id)),
      });
    });
  }

  const shown = new Set(plan.days.map((day) => day.date));
  const [farDay] = body.save.map((entry) => entry.date).filter((day) => !shown.has(day)).toSorted();
  const [week, laterWeek] = await Promise.all([body, farDay && { ...body, day: farDay }]
    .map(async (days) => days ? [await shownWeek(c, days)] : []));
  const saved = new Set(changes.map((change) => change.id));
  const texted = await textOffers(db, companyId, offers);
  return c.json({
    week: week[0],
    warning: savedWarning(saved, [...week, ...laterWeek]),
    // Whoever runs late has read on the visit itself that its customer can't be texted.
    offers: body.late ? texted.filter((offer) => !offer.opted_out) : texted,
    repeated,
    undo: {
      // A visit booked twice goes too: it was booked here, only the answer to it got lost.
      ...undoBookings({
        ...plan,
        blocks: [...plan.blocks.filter((block) => ![...twins.values()].includes(block.id)), ...after.removed.map((row) => asPlanned(row))],
      },
        [...changes, ...after.removed, ...after.added.map((added) => ({ id: added }))]),
      later: repeated && !repeat_undo,
      ...(repeat_undo && { repeat: repeat_undo }),
      assignees: [
        ...taskIds.map((task_id) => ({
          task_id, assignee_ids: crews.filter((crew) => crew.task_id === task_id).map((crew) => crew.user_id),
        })),
        ...after.tasks.map((task) => ({ task_id: task.id, assignee_ids: task.assignee_ids })),
      ],
      reminders: booked.flatMap(({ id: task_id, customer_text }) => customer_text ? [{ task_id, on: customer_text.on }] : []),
      texts: stopped_texts ?? [],
      series,
      saved_at: new Date(now).toISOString(),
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
  return c.json(await shownWeek(c, body));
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
    week: await shownWeek(c, body),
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
  return c.json({ week: await shownWeek(c, query) });
});
