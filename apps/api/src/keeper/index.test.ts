import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FilesToBringBack } from "../auth/support-requests";
import type { RemovedFiles } from "../storage/removal";
import type { KeeperEnv } from "./index";
import keeper from "./index";

interface Stored {
  version: string;
  size: number;
  uploaded: Date;
  md5?: ArrayBuffer;
}

const HOUR = 3_600_000;
const REMOVED_AT = new Date("2026-12-27T12:00:00Z");
const PHOTO = "attachments/company/photo.jpg";

const stored = (version: string, uploaded = new Date(REMOVED_AT.getTime() - HOUR)): Stored => ({
  version,
  size: 5,
  uploaded,
  md5: new ArrayBuffer(16),
});

/** A bucket that writes down in `did` what was done to it. */
function bucketOf(name: string, files: Record<string, Stored>, did: string[]) {
  const all = new Map(Object.entries(files));
  const described = (key: string) => {
    const file = all.get(key);
    if (file === undefined) return null;
    const { md5, ...rest } = file;
    const body = { cancel: vi.fn(async () => {}) };
    return { key, ...rest, checksums: { md5 }, httpMetadata: { contentType: "image/jpeg" }, body };
  };
  const isLocked = name === "locked";
  return {
    all,
    get: vi.fn(async (key: string) => described(key)),
    head: vi.fn(async (key: string) => described(key)),
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      objects: [...all.keys()].filter((key) => key.startsWith(prefix)).map((key) => described(key)),
    })),
    put: vi.fn(async (key: string, _body: unknown, _options: R2PutOptions) => {
      did.push(`${name} put ${key}`);
      all.set(key, stored("copy"));
      return described(key);
    }),
    delete: vi.fn(async (key: string) => {
      if (isLocked) throw new Error("The object is locked by the bucket policy. (10069)");
      did.push(`${name} delete ${key}`);
      all.delete(key);
    }),
  };
}

let did: string[];
beforeEach(() => {
  did = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function setUp(files: Record<string, Stored>, copies: Record<string, Stored> = {}) {
  return { FILES: bucketOf("live", files, did), DELETED_FILES: bucketOf("locked", copies, did) };
}

const hand = (env: ReturnType<typeof setUp>, keys: string[], attempts = 1) => give(env, { keys }, attempts);

async function give(env: ReturnType<typeof setUp>, body: RemovedFiles | FilesToBringBack, attempts = 1) {
  const message = { body, timestamp: REMOVED_AT, attempts, ack: vi.fn(), retry: vi.fn() };
  const batch = { messages: [message] } as unknown as MessageBatch<RemovedFiles | FilesToBringBack>;
  await keeper.queue(batch, env as unknown as KeeperEnv);
  return message;
}

describe("the keeper", () => {
  it("copies a file with its checksum, and deletes it only then", async () => {
    const env = setUp({ [PHOTO]: stored("v1") });
    const message = await hand(env, [PHOTO]);
    expect(did).toEqual([`locked put ${PHOTO}@v1`, `live delete ${PHOTO}`]);
    expect(env.DELETED_FILES.put.mock.lastCall?.[2]).toMatchObject({
      md5: new ArrayBuffer(16),
      httpMetadata: { contentType: "image/jpeg" },
      customMetadata: { removed: REMOVED_AT.toISOString() },
    });
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it("deletes nothing when the copy fails, does the others, and tries again later", async () => {
    const env = setUp({ "attachments/a": stored("v1"), "attachments/b": stored("v1") });
    env.DELETED_FILES.put.mockImplementationOnce(async () => {
      throw new Error("locked storage is down");
    });
    const message = await hand(env, ["attachments/a", "attachments/b"], 3);
    expect(env.FILES.all.size).toBe(1);
    expect(env.DELETED_FILES.all.size).toBe(1);
    expect(message.ack).not.toHaveBeenCalled();
    expect(message.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 240 });
  });

  it("deletes nothing when the copy has another size", async () => {
    const env = setUp({ [PHOTO]: { ...stored("v1"), size: 6 } });
    const message = await hand(env, [PHOTO]);
    expect(env.FILES.delete).not.toHaveBeenCalled();
    expect(message.retry).toHaveBeenCalledOnce();
  });

  it("deletes nothing when the bucket of copies is no longer locked", async () => {
    const env = setUp({ [PHOTO]: stored("v1") });
    env.DELETED_FILES.delete.mockResolvedValueOnce();
    const message = await hand(env, [PHOTO]);
    expect(env.FILES.delete).not.toHaveBeenCalled();
    expect(message.retry).toHaveBeenCalledOnce();
  });

  it("deletes nothing when the copy disappeared", async () => {
    const env = setUp({ [PHOTO]: stored("v1") });
    env.DELETED_FILES.delete.mockImplementationOnce(async (key) => {
      env.DELETED_FILES.all.delete(key);
      throw new Error("no answer");
    });
    await hand(env, [PHOTO]);
    expect(env.FILES.delete).not.toHaveBeenCalled();
  });

  it("goes on where it stopped: a file already copied, and one already gone", async () => {
    const env = setUp({ [PHOTO]: stored("v1") }, { [`${PHOTO}@v1`]: stored("copy") });
    const message = await hand(env, [PHOTO, "attachments/gone"]);
    expect(did).toEqual([`live delete ${PHOTO}`]);
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it("leaves a file that was stored under the same name since", async () => {
    const env = setUp({ [PHOTO]: stored("v2", new Date(REMOVED_AT.getTime() + 1)) });
    const message = await hand(env, [PHOTO]);
    expect(did).toEqual([]);
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it("leaves a file that was replaced while the old one was being copied", async () => {
    const env = setUp({ [PHOTO]: stored("v1") });
    env.DELETED_FILES.put.mockImplementationOnce(async (key) => {
      env.FILES.all.set(PHOTO, stored("v2"));
      env.DELETED_FILES.all.set(key, stored("copy"));
      return { size: 5 } as never;
    });
    await hand(env, [PHOTO]);
    expect(env.FILES.delete).not.toHaveBeenCalled();
  });

  it("keeps no copy of a workspace export", async () => {
    const env = setUp({ "exports/company/customers.csv": stored("v1") });
    await hand(env, ["exports/company/customers.csv"]);
    expect(did).toEqual(["live delete exports/company/customers.csv"]);
  });

  it("never waits longer than Cloudflare allows", async () => {
    const env = setUp({ [PHOTO]: { ...stored("v1"), size: 6 } });
    const message = await hand(env, [PHOTO], 20);
    expect(message.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 43_200 });
  });

  it("writes no file name in the log", async () => {
    await hand(setUp({ [PHOTO]: { ...stored("v1"), size: 6 } }), [PHOTO]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("photo.jpg");
  });
});

describe("the files of a workspace that support brought back", () => {
  const back = (env: ReturnType<typeof setUp>, ...files: string[]) => give(env, { company: "company", files });

  it("come from the newest copy, with their checksum, and the copies stay", async () => {
    const env = setUp({}, {
      [`${PHOTO}@v1`]: stored("first", new Date("2026-12-01T12:00:00Z")),
      [`${PHOTO}@v2`]: stored("second", new Date("2026-12-20T12:00:00Z")),
    });
    const message = await back(env, PHOTO);
    expect(env.DELETED_FILES.get).toHaveBeenCalledExactlyOnceWith(`${PHOTO}@v2`);
    expect(did).toEqual([`live put ${PHOTO}`]);
    expect(env.FILES.put.mock.lastCall?.[2]).toEqual({
      md5: new ArrayBuffer(16), httpMetadata: { contentType: "image/jpeg" }, onlyIf: { etagDoesNotMatch: "*" },
    });
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it("leave a file that is there, and do without one that has no copy", async () => {
    const env = setUp({ [PHOTO]: stored("v3") }, { [`${PHOTO}@v1`]: stored("copy") });
    const message = await back(env, PHOTO, "attachments/company/gone.jpg");
    expect(did).toEqual([]);
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it("are never another workspace's", async () => {
    const files = ["attachments/other/photo.jpg", "attachments/company/../other/photo.jpg", "attachments/company//photo.jpg"];
    const env = setUp({}, Object.fromEntries(files.map((file) => [`${file}@v1`, stored("copy")])));
    await back(env, ...files);
    expect(did).toEqual([]);
  });

  it("are asked for again when storage is down", async () => {
    const env = setUp({}, { [`${PHOTO}@v1`]: stored("copy") });
    env.FILES.put.mockRejectedValueOnce(new Error("down"));
    const message = await back(env, PHOTO);
    expect(message.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
  });
});
