import { afterEach, describe, expect, it, vi } from "vitest";

import { captured } from "../test/capture-mock";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { sendOpsSnapshot } from "./ops-snapshot";

vi.mock("./capture", async () => (await import("../test/capture-mock")).captureModuleMock());

const ASK = "/rest/v1/rpc/api_ops_snapshot";

function database(answer: () => unknown) {
  const env = completeEnv();
  const sb = supabaseStub(env);
  sb.on("POST", ASK, answer);
  stubFetch(sb.route);
  return env;
}

afterEach(() => {
  captured.length = 0;
  vi.unstubAllGlobals();
});

describe("the hourly totals", () => {
  it("sends the four totals and nothing else the database might answer", async () => {
    const totals = { files: 14, file_bytes: 2_731_649, calls_open: 1, calls_stuck: 0 };
    await sendOpsSnapshot(database(() => ({ ...totals, name: "Anything else" })));
    expect(captured).toEqual([
      expect.objectContaining({ kind: "event", event: "ops_snapshot", distinctId: "loonext-api", properties: totals }),
    ]);
  });

  it("fails its job when the database can't answer", async () => {
    const env = database(() => Response.json({ message: "no" }, { status: 500 }));
    await expect(sendOpsSnapshot(env)).rejects.toThrow("ops snapshot read failed");
    expect(captured).toEqual([]);
  });
});
