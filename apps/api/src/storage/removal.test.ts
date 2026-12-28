import { describe, expect, it, vi } from "vitest";

import { completeEnv } from "../test/support";
import { answerFromFiles } from "./files";
import { removeFiles } from "./removal";

const keys = Array.from({ length: 201 }, (_, index) => `attachments/${index}`);

const envWith = (more: object) => ({ ...completeEnv(), ...more });

describe("deleting files", () => {
  it("hands them to the keeper and deletes none itself", async () => {
    const bucket = { delete: vi.fn() };
    const send = vi.fn();
    await removeFiles(envWith({ REMOVED_FILES: { send }, DEPLOY_ENV: "production" }), bucket, keys);
    expect(bucket.delete).not.toHaveBeenCalled();
    expect(send.mock.calls.map(([message]) => message.keys.length)).toEqual([100, 100, 1]);
    expect(send.mock.calls.flatMap(([message]) => message.keys)).toEqual(keys);
  });

  it("deletes nothing in production without the keeper", async () => {
    const bucket = { delete: vi.fn() };
    await expect(removeFiles(envWith({ DEPLOY_ENV: "production" }), bucket, keys)).rejects.toThrow("No file was deleted");
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  it("deletes them itself on a computer that has no keeper", async () => {
    const bucket = { delete: vi.fn() };
    await removeFiles(envWith({ DEPLOY_ENV: "local" }), bucket, keys);
    expect(bucket.delete.mock.calls.flatMap(([some]) => some)).toEqual(keys);
  });

  it("keeps them on the list when they can't be handed in", async () => {
    const run = vi.fn(async (_statement: string, _values: unknown[]) => ({ body: "[]" }));
    const send = vi.fn(async () => {
      throw new Error("queue is down");
    });
    const env = envWith({ REMOVED_FILES: { send } });
    const asked = answerFromFiles(
      env,
      { delete: vi.fn() } as never,
      {
        url: new URL("https://api.loonext.com/storage/v1/object/attachments"),
        init: { method: "DELETE", body: JSON.stringify({ prefixes: ["a.jpg"] }) },
      },
      run,
    );
    await expect(asked).rejects.toThrow("queue is down");
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.lastCall?.[0]).not.toContain("delete from storage.objects");
  });
});
