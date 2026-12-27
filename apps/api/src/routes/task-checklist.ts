/**
 * A task's checklist. Mounted at /v1.
 *
 *   POST   /v1/tasks/:id/checklist          N: { items: [{ id, text, done? }], at? }
 *          Adds lines, at the end or back at `at`. The client makes the ids, so
 *          a phone with no signal can send the same lines again.
 *   PATCH  /v1/tasks/:id/checklist/:lineId  N: { text } or { done }
 *   DELETE /v1/tasks/:id/checklist/:lineId  N
 *
 * Each answers the whole list as it now is: { checklist: [{ id, text, done }] }.
 * On a repeating task the lines are also those of the later ones; ticks are not.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { parseJsonBody, pathUuid, unwrap } from "./core/http";
import { requireTask } from "./task-activity";

const LINES_MAX = 50;
const lineText = z.string().trim().min(1).max(200);

export const addSchema = z.strictObject({
  items: z.array(z.strictObject({ id: z.uuid(), text: lineText, done: z.boolean().optional() })).min(1).max(LINES_MAX),
  at: z.int().min(0).max(LINES_MAX).optional(),
});

export const changeSchema = z.union([z.strictObject({ text: lineText }), z.strictObject({ done: z.boolean() })]);

const outcomeSchema = z.object({
  outcome: z.enum(["ok", "not_found", "line_gone", "full"]),
  checklist: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })).optional(),
});

export const taskChecklistRoutes = new Hono<AppEnv>();

async function changeList(c: Context<AppEnv>, change: Record<string, unknown>): Promise<Response> {
  const db = getDb(getEnv(c.env));
  const task = await requireTask(c, db, pathUuid(c, "id"), "note");
  if (task instanceof Response) return task;
  const result = outcomeSchema.parse(unwrap(await db.rpc("api_task_checklist", {
    p_company_id: c.get("companyId"),
    p_task_id: task.id,
    p_actor_user_id: c.get("userId"),
    p_change: change,
  }), "change checklist"));
  switch (result.outcome) {
    case "not_found": {
      return errorResponse(c, "not_found", "No such task.", { key: "apiRefusals.bookingNotFound" });
    }
    case "line_gone": {
      return errorResponse(c, "not_found", "Somebody took that off the checklist.", { key: "apiRefusals.checklistLineGone" });
    }
    case "full": {
      return errorResponse(c, "conflict", "A checklist can have up to 50 items.", { key: "apiRefusals.checklistFull" });
    }
    default: {
      return c.json({ checklist: result.checklist ?? [] });
    }
  }
}

taskChecklistRoutes.post("/tasks/:id/checklist", requireCapability("conversations.note"), async (c) => {
  const { items, at } = await parseJsonBody(c, addSchema);
  return changeList(c, { add: items, ...(at === undefined ? {} : { at }) });
});

taskChecklistRoutes.patch("/tasks/:id/checklist/:lineId", requireCapability("conversations.note"), async (c) =>
  changeList(c, { id: pathUuid(c, "lineId"), ...(await parseJsonBody(c, changeSchema)) }));

taskChecklistRoutes.delete("/tasks/:id/checklist/:lineId", requireCapability("conversations.note"), async (c) =>
  changeList(c, { remove: pathUuid(c, "lineId") }));
