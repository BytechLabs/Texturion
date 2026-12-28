import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { askDirectly } from "../live/ask";
import { matchStoredFiles } from "./match";

vi.mock(import("../live/ask"), () => ({ askDirectly: vi.fn() }));

const asked = vi.mocked(askDirectly);
const DAY = 86_400_000;

/** A bucket with these files, given out two at a time. The number is how many days ago each came. */
function bucketOf(files: Record<string, number>) {
  const all = Object.entries(files)
    .map(([key, days]) => ({ key, uploaded: new Date(Date.now() - days * DAY) }))
    .toSorted((a, b) => (a.key < b.key ? -1 : 1));
  return {
    list: vi.fn(async ({ cursor = "0" }: { cursor?: string }) => {
      const start = Number(cursor);
      const truncated = start + 2 < all.length;
      return { objects: all.slice(start, start + 2), truncated, cursor: String(start + 2) };
    }),
    head: vi.fn(async (key: string) => all.find((file) => file.key === key) ?? null),
    delete: vi.fn(),
  };
}

const run = (FILES: ReturnType<typeof bucketOf>) =>
  matchStoredFiles({ DB: { connectionString: "postgres://" }, FILES } as unknown as Env);

const page = (listed: number, without_file: string[] = [], unlisted: string[] = []) =>
  JSON.stringify({ listed, without_file, unlisted });

beforeEach(() => {
  asked.mockReset();
});

describe("matching the stored files with the list of them", () => {
  it("asks about every stretch once, and the last one without an end", async () => {
    asked.mockResolvedValue(page(2));
    await run(bucketOf({ "a/1": 0, "a/2": 0, "a/3": 0, "a/4": 0, "a/5": 0 }));
    expect(asked.mock.calls.map((call) => call[2])).toEqual([
      ["", "a/2", '["a/1","a/2"]'],
      ["a/2", "a/4", '["a/3","a/4"]'],
      ["a/4", null, '["a/5"]'],
    ]);
  });

  it("deletes a file nobody listed after 30 days and not before", async () => {
    const bucket = bucketOf({ "a/new": 29, "a/old": 31, "a/one": 40, "a/two": 40 });
    asked.mockResolvedValueOnce(page(0, [], ["a/new", "a/old"])).mockResolvedValueOnce(page(2))
      .mockResolvedValueOnce(page(0, [], ["a/old"]));
    await run(bucket);
    expect(bucket.delete).toHaveBeenCalledExactlyOnceWith(["a/old"]);
  });

  it("says so from the second day, and leaves the file", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const bucket = bucketOf({ "a/new": 0, "a/stuck": 2 });
    asked.mockResolvedValue(page(0, [], ["a/new", "a/stuck"]));
    await run(bucket);
    expect(bucket.delete).not.toHaveBeenCalled();
    expect(said.mock.calls.flat().map(String).join(" ")).toContain("1 files were on no list and 0 of them go now");
  });

  it("keeps a file that was listed in the meantime", async () => {
    const bucket = bucketOf({ "a/old": 31, "a/one": 40 });
    asked.mockResolvedValueOnce(page(1, [], ["a/old"])).mockResolvedValueOnce(page(1));
    await run(bucket);
    expect(asked.mock.lastCall?.[2]).toEqual(["a/old", "a/old", '["a/old"]']);
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  it("leaves more than a hundred to a person", async () => {
    const gone = Array.from({ length: 101 }, (_, index) => `a/${index}`);
    asked.mockResolvedValue(page(1000, gone));
    await expect(run(bucketOf({}))).rejects.toThrow("Nothing was changed");
    expect(asked).toHaveBeenCalledOnce();
  });

  it("takes an entry off the list only when its file is really gone", async () => {
    const bucket = bucketOf({ "a/1": 2, "a/back": 0 });
    asked.mockResolvedValueOnce(page(6, ["a/back", "a/gone"]));
    await run(bucket);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(asked.mock.lastCall?.[2]).toEqual(['["a/gone"]']);
  });

  it.each([
    ["an empty bucket", {}, page(2, ["a/1", "a/2"])],
    ["an empty list", { "a/1": 40, "a/2": 40 }, page(0, [], ["a/1", "a/2"])],
  ])("changes nothing with %s", async (_, files, found) => {
    const bucket = bucketOf(files);
    asked.mockResolvedValue(found);
    await expect(run(bucket)).rejects.toThrow("Nothing was changed");
    expect(asked).toHaveBeenCalledOnce();
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  it("has nothing to do where files aren't in R2", async () => {
    await matchStoredFiles({} as Env);
    expect(asked).not.toHaveBeenCalled();
  });
});
