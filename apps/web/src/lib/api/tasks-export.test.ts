import { expect, it, vi } from "vitest";

import { createApiClient } from "./core";
import { fetchTasksExport } from "./tasks-export";
import { fetchInputUrl } from "./test-support";

it("asks for the tasks of this view, in the reader's language (#745)", async () => {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response("a,b"));
  const request = createApiClient({
    baseUrl: "https://api.example.com/", getAccessToken: async () => "tok", fetch,
  });
  const { filename } = await fetchTasksExport(
    request, "co-1", { status: "open", assigned_user_id: "me" }, "fr-CA",
  );
  const [[url, init]] = fetch.mock.calls;
  const sent = new URL(fetchInputUrl(url));
  expect(sent.pathname).toBe("/v1/tasks/export.csv");
  expect(sent.searchParams.get("status")).toBe("open");
  expect(sent.searchParams.get("assigned_user_id")).toBe("me");
  expect(sent.searchParams.get("lang")).toBe("fr-CA");
  expect(sent.searchParams.has("cursor")).toBe(false);
  expect(init?.headers).toMatchObject({ "X-Company-Id": "co-1" });
  expect(filename).toBe("tasks.csv");
});
