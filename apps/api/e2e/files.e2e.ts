/**
 * Stored files, through the same supabase-js calls the server makes.
 *
 * This runs twice in CI: over HTTP against Supabase Storage, and with files in
 * R2 (`FILES`). Both have to give the same answers.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "../src/db";
import { getEnv } from "../src/env";
import { matchStoredFiles } from "../src/storage/match";
import { startHarness } from "./harness";
import type { Harness } from "./harness";

let h: Harness;
let folder: string;

const attachments = () => getDb(getEnv(h.env)).storage.from("attachments");

async function textOf(path: string): Promise<string | undefined> {
  const { data } = await attachments().download(path);
  return data?.text();
}

const bytes = (text: string) => Uint8Array.from(new TextEncoder().encode(text)).buffer;

/** Opens a signed link wherever this run serves them from. */
async function open(link: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request(link, { headers });
  return h.env.FILES === undefined ? fetch(request) : h.fetch(request);
}

beforeAll(async () => {
  h = await startHarness();
  folder = `${h.runId}/files`;
});

afterAll(async () => {
  const { data } = await attachments().list(folder);
  await attachments().remove((data ?? []).map(({ name }) => `${folder}/${name}`));
  await h.close();
});

describe("stored files", () => {
  it("keeps a file and gives it back", async () => {
    const path = `${folder}/a photo.png`;
    const saved = await attachments().upload(path, bytes("picture"), { contentType: "image/png" });
    expect(saved.error).toBeNull();
    expect(saved.data).toMatchObject({ path, fullPath: `attachments/${path}` });

    const { data } = await attachments().download(path);
    expect(data?.type).toBe("image/png");
    await expect(data?.text()).resolves.toBe("picture");
  });

  it("writes over a file only when told to", async () => {
    const path = `${folder}/notes.txt`;
    const text = { contentType: "text/plain" };
    await attachments().upload(path, bytes("first"), text);

    const again = await attachments().upload(path, bytes("second"), text);
    expect(again.error).toMatchObject({ statusCode: "409", message: "The resource already exists" });
    await expect(textOf(path)).resolves.toBe("first");

    const replaced = await attachments().upload(path, new Blob(["third"], { type: "text/plain" }), {
      ...text,
      upsert: true,
    });
    expect(replaced.error).toBeNull();
    await expect(textOf(path)).resolves.toBe("third");
    expect(
      h.sql(`select metadata->>'size' from storage.objects where name = '${path}'`).trim(),
    ).toBe("5");
  });

  it("turns away a type or a size the bucket doesn't take", async () => {
    const web = await attachments().upload(`${folder}/page.html`, bytes("<p>"), {
      contentType: "text/html",
    });
    expect(web.error).toMatchObject({
      statusCode: "415",
      message: "mime type text/html is not supported",
    });

    const { storage } = getDb(getEnv(h.env));
    const large = await storage
      .from("voicemail-greetings")
      .upload(`${folder}/long.mp3`, new ArrayBuffer(2_097_153), { contentType: "audio/mpeg" });
    expect(large.error).toMatchObject({ statusCode: "413" });

    const nowhere = await storage.from("no-such-place").upload("a.txt", bytes("a"));
    expect(nowhere.error).toMatchObject({ statusCode: "404", message: "Bucket not found" });
  });

  it.runIf(process.env.LOONEXT_E2E_DATABASE_URL)("stops at the ceiling for everybody together", async () => {
    const path = `${folder}/one too many.txt`;
    const total = () =>
      Number(h.sql("select stored_bytes from public.stored_files_total").trim());
    const share = () => h.sql(`select uploads from public.stored_files_month where folder = '${h.runId}'`);
    const before = total();
    const shared = share();
    const save = () =>
      attachments().upload(path, bytes("12345"), { contentType: "text/plain", upsert: true });

    h.sql(`update public.stored_files_total set most_bytes = ${before + 4}`);
    try {
      expect((await save()).error?.message).toContain("No more files are taken");
      expect((await attachments().list(folder, { search: "one too many" })).data).toEqual([]);
      // A refused one takes nothing from the workspace's own share.
      expect(share()).toBe(shared);
      // What a customer sends in still arrives.
      const incoming = getDb(getEnv(h.env)).storage.from("mms-media");
      h.sql(`update public.stored_files_total set most_bytes = ${before + 1000}, stored_bytes = ${before + 1000}`);
      expect((await incoming.upload(`${folder}/in.jpg`, bytes("12345"), { contentType: "image/jpeg" })).error).toBeNull();
      await incoming.remove([`${folder}/in.jpg`]);
      h.sql(`update public.stored_files_total set stored_bytes = ${before}`);
    } finally {
      h.sql("update public.stored_files_total set most_bytes = default");
    }
    await save();
    await save();
    expect(total()).toBe(before + 5);
    await attachments().remove([path]);
    expect(total()).toBe(before);
  });

  it.runIf(process.env.LOONEXT_E2E_DATABASE_URL)("stops one workspace at its own share", async () => {
    const save = (name: string) =>
      attachments().upload(name, bytes("12345"), { contentType: "text/plain", upsert: true });
    expect((await save(`${folder}/share.txt`)).error).toBeNull();

    h.sql(`update public.stored_files_month m set uploads = t.most_uploads_each
           from public.stored_files_total t where m.folder = '${h.runId}'`);
    expect((await save(`${folder}/over.txt`)).error).toMatchObject({ statusCode: "507" });

    const neighbour = `${h.runId}-next-door/a.txt`;
    expect((await save(neighbour)).error).toBeNull();
    await attachments().remove([neighbour]);
    h.sql(`delete from public.stored_files_month where folder like '${h.runId}%'`);
  });

  it("lists a folder by name, a page at a time", async () => {
    const inside = `${folder}/list`;
    for (const name of ["b.txt", "a.txt", "deeper/c.txt"]) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time is enough here
      await attachments().upload(`${inside}/${name}`, bytes(name), { contentType: "text/plain" });
    }
    const by = { sortBy: { column: "name", order: "asc" } };
    const all = await attachments().list(inside, by);
    expect(all.data?.map(({ name, id }) => [name, id !== null])).toEqual([
      ["a.txt", true],
      ["b.txt", true],
      ["deeper", false],
    ]);
    expect(all.data?.[0].metadata).toMatchObject({ size: 5, mimetype: "text/plain" });

    const second = await attachments().list(inside, { ...by, limit: 1, offset: 1 });
    expect(second.data?.map(({ name }) => name)).toEqual(["b.txt"]);
    const searched = await attachments().list(inside, { search: "b.txt", limit: 1 });
    expect(searched.data?.map(({ name }) => name)).toEqual(["b.txt"]);

    await attachments().remove(["a.txt", "b.txt", "deeper/c.txt"].map((name) => `${inside}/${name}`));
    expect((await attachments().list(inside)).data).toEqual([]);
  });

  it("opens a file from its link, whole or in part", async () => {
    const path = `${folder}/clip one.png`;
    await attachments().upload(path, bytes("0123456789"), { contentType: "image/png" });
    const { data } = await attachments().createSignedUrl(path, 60);
    const link = data?.signedUrl ?? "";

    const whole = await open(link);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("image/png");
    expect(whole.headers.get("access-control-allow-origin")).toBe("*");
    await expect(whole.text()).resolves.toBe("0123456789");

    const part = await open(link, { Range: "bytes=2-4" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-4/10");
    await expect(part.text()).resolves.toBe("234");

    const end = await open(link, { Range: "bytes=-3" });
    expect(end.headers.get("content-range")).toBe("bytes 7-9/10");
    await expect(end.text()).resolves.toBe("789");

    const beyond = await open(link, { Range: "bytes=50-60" });
    expect(beyond.status).toBe(416);
  });

  it("saves a file under the name in its link", async () => {
    const path = `${folder}/clip one.png`;
    const plain = await attachments().createSignedUrl(path, 60, { download: true });
    expect((await open(plain.data?.signedUrl ?? "")).headers.get("content-disposition")).toMatch(
      /^attachment/u,
    );
    const named = new URL(plain.data?.signedUrl ?? "");
    named.searchParams.set("download", "Été.png");
    expect((await open(named.toString())).headers.get("content-disposition")).toContain(
      "filename*=UTF-8''%C3%89t%C3%A9.png",
    );
  });

  it("refuses a link that was changed, ended, or names no file", async () => {
    const path = `${folder}/clip one.png`;
    const { data } = await attachments().createSignedUrl(path, 1);
    const link = data?.signedUrl ?? "";
    const other = await open(link.replace("clip%20one.png", "notes.txt"));
    expect(other.status).toBe(400);
    await new Promise((resolve) => {
      setTimeout(resolve, 2100);
    });
    expect((await open(link)).status).toBe(400);

    const missing = await attachments().createSignedUrl(`${folder}/nothing.png`, 60);
    expect(missing.error).toMatchObject({ message: "Object not found" });
    const { data: several } = await attachments().createSignedUrls(
      [path, `${folder}/nothing.png`],
      60,
    );
    expect(several?.map(({ error }) => error)).toEqual([
      null,
      "Either the object does not exist or you do not have access to it",
    ]);
  });

  it("leaves nothing behind when keeping a file fails", async (test) => {
    const bucket = getEnv(h.env).FILES;
    if (bucket === undefined) return test.skip();
    const path = `${folder}/half.txt`;
    const text = { contentType: "text/plain" };
    const breaks = {
      delete: (keys: string | string[]) => bucket.delete(keys),
      put: async (key: string) => {
        await bucket.put(key, "half");
        throw new Error("the connection broke");
      },
    };
    const { storage } = getDb(getEnv({ ...h.env, FILES: breaks }));
    const failed = await storage.from("attachments").upload(path, bytes("half"), text);
    expect(failed.error).not.toBeNull();
    await expect(bucket.head(`attachments/${path}`)).resolves.toBeNull();
    const again = await attachments().upload(path, bytes("whole"), text);
    expect(again.error).toBeNull();
    await expect(textOf(path)).resolves.toBe("whole");
  });

  it("brings the list back in step with the files", async (test) => {
    const env = getEnv(h.env);
    const { FILES: bucket } = env;
    if (bucket === undefined) return test.skip();
    const listTwoDaysAgo = (path: string) =>
      h.sql(
        `update storage.objects set created_at = now() - interval '2 days'
         where bucket_id = 'attachments' and name = '${path}'`,
      );
    const text = { contentType: "text/plain" };
    const [lost, justLost, kept] = ["lost.txt", "just lost.txt", "kept é.txt"].map((name) => `${folder}/${name}`);
    for (const path of [lost, justLost, kept]) {
      expect((await attachments().upload(path, bytes(path), text)).error).toBeNull();
    }
    listTwoDaysAgo(lost);
    listTwoDaysAgo(kept);
    await bucket.delete([`attachments/${lost}`, `attachments/${justLost}`]);
    await bucket.put(`attachments/${folder}/unlisted.txt`, "nobody knows about this");

    await matchStoredFiles(env);

    const { data } = await attachments().list(folder, { search: "" });
    const names = data?.map(({ name }) => name) ?? [];
    expect(names).toContain("kept é.txt");
    expect(names).toContain("just lost.txt");
    expect(names).not.toContain("lost.txt");
    // It could still be put back, so it waits for 30 days.
    await expect(bucket.head(`attachments/${folder}/unlisted.txt`)).resolves.not.toBeNull();
    await attachments().remove([justLost, kept]);
  });

  it("forgets a deleted file", async () => {
    const path = `${folder}/clip one.png`;
    const { data } = await attachments().createSignedUrl(path, 60);
    const removed = await attachments().remove([path]);
    expect(removed.data?.map(({ name }) => name)).toEqual([path]);
    expect((await attachments().download(path)).error).not.toBeNull();
    expect((await open(data?.signedUrl ?? "")).ok).toBe(false);
    expect((await attachments().remove([path])).data).toEqual([]);
  });
});
