import { expect, it } from "vitest";

import type { TaskLink } from "@/lib/api/types";

import { linksToShow } from "./task-links-section";

const link = (relation: TaskLink["relation"], done: boolean): TaskLink =>
  ({ relation, done, task_id: `${relation}-${done}`, number: 4, title: "Order the part" });

it("stops listing what held a task up once that is done", () => {
  const rows = [link("blocked_by", true), link("blocked_by", false), link("sub_task", true), link("blocks", true)];
  expect(linksToShow(rows).map((row) => row.task_id)).toEqual(["blocked_by-false", "sub_task-true", "blocks-true"]);
});
