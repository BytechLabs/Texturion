import { estimateSegments, FEWEST_OFFERED_TIMES, MOST_OFFERED_TIMES, resolveLocale, visitOfferTexts } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { requireConversationAccess, resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError } from "../http/errors";
import { resolveDestinationClock } from "../messaging/destination-clock";
import { loadQuoteSendView } from "../messaging/quote-texts";
import { dispatchOutbound, gateOutboundSend, runPreSendGates } from "../messaging/send";
import { reportHandledFailure } from "../observability/capture";
import { tellBooked, upcomingBookings } from "../tasks/booking-alerts";
import { wallClock } from "../tasks/planner";
import {
  busyTimes, offeredInstants, offerExpiresAt, shownTimes, suggestedTimes,
} from "../tasks/visit-offers";
import { visitTextSendAt } from "../tasks/visit-texts";
import { parseJsonBody, parseWith, pathUuid, unwrap } from "./core/http";
import { date, duration, localTime, readPlan, refusal } from "./dispatch";

const id = z.uuid();
const time = z.object({ date, start: localTime, end: localTime });
const people = z.array(id).max(10).refine((ids) => new Set(ids).size === ids.length);

export const previewOffer = z.object({
  task_id: id,
  /** Left out: whoever is on the task. Empty is nobody yet. */
  assignee_ids: people.optional(),
  /** Left out: three are suggested. */
  times: z.array(time).min(FEWEST_OFFERED_TIMES).max(MOST_OFFERED_TIMES).optional(),
  /** How long a suggested visit is. */
  minutes: duration.optional(),
});

export const sendOffer = z.object({
  /** Made by the app, so pressing twice sends one text. */
  id,
  task_id: id,
  assignee_ids: people,
  /** `busy` as it was shown, so a time taken since isn't offered without a word. */
  times: z.array(time.extend({ busy: z.boolean() })).min(FEWEST_OFFERED_TIMES).max(MOST_OFFERED_TIMES),
  /** The text as it was shown. Nothing else is sent. */
  text: z.string().max(1600),
});

/** Left out: every offer the person may see, which For you asks for. */
const listQuery = z.object({ task_id: id.optional(), conversation_id: id.optional() });

/** Longer than sending one text takes. */
const SENDING_MS = 60_000;

interface VisitOffer {
  id: string;
  task_id: string;
  conversation_id: string;
  title: string;
  customer: string | null;
  times: { starts_at: string; ends_at: string }[];
  assignee_ids: string[];
  expires_at: string;
  /** The number they answered with when that couldn't be booked by itself. */
  picked: number | null;
  /** Somebody who would go has something else at that time. */
  clash: boolean;
}

const refuse = {
  times: () => new ApiError("validation_failed", "Choose two or three different times, at least two hours from now.", { key: "apiRefusals.offerTimes" }),
  taken: () => new ApiError("conflict", "One of these times was just taken. Look at them again.", { key: "apiRefusals.offerTaken" }),
  changed: () => new ApiError("conflict", "The text changed. Read it again before you send it.", { key: "apiRefusals.offerChanged" }),
  booked: () => new ApiError("conflict", "This task is already booked or done.", { key: "apiRefusals.offerBooked" }),
  notSent: () => new ApiError("conflict", "The text didn't go. Offer the times again.", { key: "apiRefusals.offerNotSent" }),
  over: () => new ApiError("conflict", "This time can't be booked any more. Pick another in the planner.", { key: "apiRefusals.offerOver" }),
};

/** The task and the thread its customer is texted in, for somebody who may text there. */
async function taskToOffer(c: Context<AppEnv>, taskId: string) {
  const db = getDb(getEnv(c.env));
  const [companyId, userId] = [c.get("companyId"), c.get("userId")];
  // Two weeks from today, which also says whether this person can see the task at all.
  const plan = await readPlan(c, { day: new Date().toISOString().slice(0, 10), days: 14, task: taskId });
  const task = plan.tasks.find((entry) => entry.id === taskId);
  if (!task?.conversation_id) throw refusal("not_found");
  const conversationId = task.conversation_id;
  await requireConversationAccess(db, { companyId, userId, role: c.get("role"), conversationId, need: "text" });
  return { db, companyId, userId, plan, task, conversationId };
}

type TaskToOffer = Awaited<ReturnType<typeof taskToOffer>>;

/** How often this work comes back, once it was done before: the first time there is nothing to refer to. */
async function comesBackEvery({ db, companyId, task }: TaskToOffer) {
  if (task.series?.kind !== "after_done") return null;
  const found = unwrap<{ occurrence_no: number | null }[]>(
    await db.from("tasks").select("occurrence_no").eq("company_id", companyId).eq("id", task.id).limit(1),
    "offered task",
  );
  return (found[0]?.occurrence_no ?? 1) > 1 ? task.series : null;
}

async function offerTexts(offered: TaskToOffer, startsAt: string[]) {
  const { db, companyId, plan, conversationId } = offered;
  const [{ view, fromNumber }, comesBack] = await Promise.all([
    loadQuoteSendView(db, companyId, conversationId), comesBackEvery(offered),
  ]);
  const { timezone } = await resolveDestinationClock(db, {
    companyId, phoneE164: view.contact_phone_e164, contactTimezone: view.contacts?.timezone ?? null, companyTimezone: plan.timezone,
  });
  const texts = visitOfferTexts({
    locale: resolveLocale(view.contacts?.locale ?? null, view.companies.locale ?? null),
    businessName: view.companies.name, startsAt, timeZone: timezone, businessTimeZone: plan.timezone, comesBack,
  });
  return { ...texts, view, fromNumber };
}

/** Who can go: on the team, and able to open the customer's line. */
const isOnTeam = (plan: TaskToOffer["plan"], ids: string[]) =>
  ids.every((userId) => plan.members.some((member) => member.id === userId));

export const visitOfferRoutes = new Hono<AppEnv>();

/** What is still going on with the times offered for a task, in a conversation or anywhere. */
visitOfferRoutes.get("/visit-offers", requireCapability("conversations.read"), async (c) => {
  const query = parseWith(listQuery, c.req.query());
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const offers = unwrap<VisitOffer[]>(await db.rpc("api_visit_offers", {
    p_company_id: companyId, p_task_id: query.task_id ?? null, p_conversation_id: query.conversation_id ?? null,
  }), "visit offers");
  if (offers.length === 0) return c.json({ offers });
  const [access, lines] = await Promise.all([
    resolveNumberAccess(db, { companyId, userId: c.get("userId"), role: c.get("role") }),
    db.from("conversations").select("id,phone_number_id").eq("company_id", companyId)
      .in("id", offers.map((offer) => offer.conversation_id))
      .then((result) => unwrap<{ id: string; phone_number_id: string | null }[]>(result, "lines of visit offers")),
  ]);
  const open = new Set(lines.flatMap((line) => access.levelFor(line.phone_number_id) === "none" ? [] : [line.id]));
  return c.json({ offers: offers.filter((offer) => open.has(offer.conversation_id)) });
});

/** The times, who is free then, and the very text the customer would get. Nothing is saved or sent. */
visitOfferRoutes.post("/visit-offers/preview", requireCapability("conversations.send"), requireCapability("conversations.note"), async (c) => {
  const body = await parseJsonBody(c, previewOffer);
  const offered = await taskToOffer(c, body.task_id);
  const { db, companyId, plan, task } = offered;
  const now = Date.now();
  const going = body.assignee_ids ?? (task.assignee_ids ?? []).filter((userId) => isOnTeam(plan, [userId]));
  if (!isOnTeam(plan, going)) throw refusal("assignee");
  const chosen = body.times ? offeredInstants(body.times, plan.timezone, now) : null;
  if (body.times && !chosen) throw refuse.times();
  const [from, to] = chosen
    ? [chosen[0].starts_at, chosen.at(-1)!.ends_at]
    : [plan.days[0].start, plan.days.at(-1)!.end];
  const busy = await busyTimes(db, companyId, task.id, from, to);
  const times = chosen ?? suggestedTimes(plan, busy, { taskId: task.id, people: going, minutes: body.minutes }, now);
  const { text } = await offerTexts(offered, times.map((entry) => entry.starts_at));
  return c.json({ assignee_ids: going, times: shownTimes(times, going, busy, plan.timezone), text });
});

visitOfferRoutes.post("/visit-offers", requireCapability("conversations.send"), requireCapability("conversations.note"), async (c) => {
  const body = await parseJsonBody(c, sendOffer);
  const env = getEnv(c.env);
  const offered = await taskToOffer(c, body.task_id);
  const { db, companyId, userId, plan, task, conversationId } = offered;
  const now = Date.now();
  if (!isOnTeam(plan, body.assignee_ids)) throw refusal("assignee");
  const times = offeredInstants(body.times, plan.timezone, now);
  if (!times) throw refuse.times();
  const { text, booked, view, fromNumber } = await offerTexts(offered, times.map((entry) => entry.starts_at));
  if (text !== body.text) throw refuse.changed();
  const clearance = await runPreSendGates(env, companyId, view.contact_phone_e164);

  const taken = new Set(body.times.flatMap((entry) => entry.busy ? [`${entry.date} ${entry.start}`] : []));
  const known = times.flatMap((entry, index) => {
    const { date: day, time: start } = wallClock(Date.parse(entry.starts_at), plan.timezone);
    return taken.has(`${day} ${start}`) ? [index + 1] : [];
  });
  const opened = unwrap<string>(await db.rpc("api_open_visit_offer", {
    p_id: body.id, p_company_id: companyId, p_actor_id: userId, p_task_id: task.id,
    p_times: times.map((entry, index) => ({ ...entry, booked_text: booked[index] })),
    p_assignee_ids: body.assignee_ids, p_known: known, p_expires_at: offerExpiresAt(times, now),
  }), "open visit offer");
  if (opened === "taken") throw refuse.taken();
  if (opened === "booked") throw refuse.booked();
  if (opened === "assignee") throw refusal("assignee");
  if (opened !== "ok") throw refusal("not_found");

  const { message, existing } = await gateOutboundSend(db, {
    env, companyId, conversationId, senderUserId: userId, body: text,
    idempotencyKey: `visit-offer:${body.id}`, segmentsEstimate: estimateSegments(text).segments,
  }).catch(async (error: unknown) => {
    // Nothing was written to the customer, so the times aren't held for them either.
    await db.from("visit_offers").delete().eq("company_id", companyId).eq("id", body.id).is("message_id", null);
    throw error;
  });
  if (!unwrap<boolean>(await db.rpc("api_send_visit_offer", {
    p_company_id: companyId, p_id: body.id, p_message_id: message.id,
  }), "send visit offer")) throw refuse.notSent();
  // Pressed twice: the first press is sending it, unless it stopped half way.
  if (existing && !message.telnyx_message_id && (message.status === "failed" || now - Date.parse(message.created_at) > SENDING_MS)) {
    throw refuse.notSent();
  }
  if (existing) return c.json({ id: body.id, message_id: message.id }, 200);
  const sent = await dispatchOutbound(env, db, message, {
    from: fromNumber, to: view.contact_phone_e164, text, mediaUrls: [], clearance,
  });
  if (!sent.telnyx_message_id) throw refuse.notSent();
  return c.json({ id: body.id, message_id: sent.id }, 201);
});

/** The offer, for somebody who may text its customer. */
async function offerOf(c: Context<AppEnv>) {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const [offer] = unwrap<{ id: string; conversation_id: string }[]>(
    await db.from("visit_offers").select("id,conversation_id").eq("company_id", companyId).eq("id", pathUuid(c, "id")).limit(1),
    "visit offer",
  );
  if (!offer) throw refusal("not_found");
  await requireConversationAccess(db, {
    companyId, userId: c.get("userId"), role: c.get("role"), conversationId: offer.conversation_id, need: "text",
  });
  return { db, companyId, offer };
}

/**
 * Books the time a customer answered with, when that couldn't happen by itself.
 * `text` is null when it is too late to tell them by text, so somebody has to.
 */
visitOfferRoutes.post("/visit-offers/:id/book", requireCapability("conversations.send"), requireCapability("conversations.note"), async (c) => {
  const env = getEnv(c.env);
  const { db, companyId, offer } = await offerOf(c);
  const { view } = await loadQuoteSendView(db, companyId, offer.conversation_id);
  const { timezone, source, region } = await resolveDestinationClock(db, {
    companyId, phoneE164: view.contact_phone_e164, contactTimezone: view.contacts?.timezone ?? null,
  });
  const result = unwrap<{ outcome: string; task_id: string; title: string; conversation_id: string; starts_at: string; clash: boolean; text: { recipient: string | null; send_at: string } | null }>(
    await db.rpc("api_book_picked_time", {
      p_company_id: companyId, p_actor_id: c.get("userId"), p_id: offer.id,
      p_send_at: visitTextSendAt(Date.now(), timezone, region).toISOString(), p_clock_timezone: timezone, p_clock_source: source,
    }), "book picked time");
  if (result.outcome !== "booked") throw refuse.over();
  const { timezone: workspaceZone } = await readPlan(c, { day: result.starts_at.slice(0, 10), days: 1 });
  await tellBooked(env, db, {
    companyId, actorId: c.get("userId"), timezone: workspaceZone, before: [],
    tasks: [{ id: result.task_id, title: result.title, conversation_id: result.conversation_id }],
    after: await upcomingBookings(db, companyId, [result.task_id]),
  }).catch((error: unknown) => reportHandledFailure(env, "booking-alert", error));
  return c.json({ task_id: result.task_id, starts_at: result.starts_at, clash: result.clash, text: result.text });
});

/** Ends an offer. The customer isn't told, and what they answer after this waits for somebody to read it. */
visitOfferRoutes.delete("/visit-offers/:id", requireCapability("conversations.send"), requireCapability("conversations.note"), async (c) => {
  const { db, companyId, offer } = await offerOf(c);
  const isOver = unwrap<boolean>(await db.rpc("api_end_visit_offer", { p_company_id: companyId, p_id: offer.id }), "end visit offer");
  if (!isOver) throw refuse.booked();
  return c.body(null, 204);
});
