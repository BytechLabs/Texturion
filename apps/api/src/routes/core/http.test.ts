import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiError, errorResponse } from "../../http/errors";
import {
  assertBodyWithinLimit,
  limitJsonBody,
  MAX_JSON_BODY_BYTES,
  parseJsonBody,
} from "./http";

const LIMIT = 64 * 1024;

const app = new Hono();
app.onError((error, c) =>
  error instanceof ApiError
    ? errorResponse(c, error.code, error.message)
    : c.text(String(error), 500),
);
app.post("/json", async (c) => c.json(await parseJsonBody(c, z.object({ text: z.string() }))));
app.post("/large-json", async (c) => {
  assertBodyWithinLimit(c, 3 * MAX_JSON_BODY_BYTES);
  const body = await parseJsonBody(c, z.object({ text: z.string() }));
  return c.json({ length: body.text.length });
});
app.post("/form", async (c) => {
  assertBodyWithinLimit(c, LIMIT);
  const form = await c.req.raw.formData().catch(() => null);
  const file = form?.get("file") as File | string | null | undefined;
  if (!file || typeof file === "string") return c.text("not a form", 422);
  return c.json({ name: form?.get("name"), size: file.size });
});
app.use("/raw/*", limitJsonBody);
app.post("/raw/text", async (c) => c.json({ length: (await c.req.text()).length }));
app.get("/raw/nothing", (c) => c.text("ok"));

/** A body sent in pieces with no length declared; `read` counts the pieces taken. */
function streamed(bytes: Uint8Array, headers: Record<string, string> = {}) {
  const counter = { read: 0 };
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + 16 * 1024));
      at += 16 * 1024;
      counter.read += 1;
    },
  });
  return { counter, init: { method: "POST", headers, body, duplex: "half" } as RequestInit };
}

const encode = (text: string) => new TextEncoder().encode(text);

async function formBody(size: number) {
  const data = new FormData();
  data.append("name", "roof");
  data.append("file", new File([new Uint8Array(size)], "roof.jpg", { type: "image/jpeg" }));
  const request = new Request("http://x/", { method: "POST", body: data });
  return {
    bytes: new Uint8Array(await request.arrayBuffer()),
    type: request.headers.get("content-type")!,
  };
}

describe("a request body and its limit", () => {
  it("refuses a declared length over the limit without reading the body", async () => {
    const { init, counter } = streamed(encode("{}"), { "content-length": String(MAX_JSON_BODY_BYTES + 1) });
    const res = await app.request("/json", init);
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({
      error: { message: "Request body exceeds the 1 MB upload limit." },
    });
    expect(counter.read).toBeLessThanOrEqual(1);
  });

  it("reads a streamed JSON body that fits", async () => {
    const text = "é".repeat(40_000);
    const res = await app.request("/json", streamed(encode(JSON.stringify({ text }))).init);
    await expect(res.json()).resolves.toEqual({ text });
  });

  it("stops reading a streamed body once it passes the limit", async () => {
    const { init, counter } = streamed(encode(JSON.stringify({ text: "a".repeat(8 * MAX_JSON_BODY_BYTES) })));
    const res = await app.request("/json", init);
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({
      error: { message: "Request body exceeds the 1 MB upload limit." },
    });
    expect(counter.read).toBeLessThan(80);
  });

  it("keeps a route's own larger limit", async () => {
    const text = "a".repeat(2 * MAX_JSON_BODY_BYTES);
    const res = await app.request("/large-json", streamed(encode(JSON.stringify({ text }))).init);
    await expect(res.json()).resolves.toEqual({ length: text.length });
  });

  it("reads a form with a file, with and without a declared length", async () => {
    const { bytes, type } = await formBody(20_000);
    const declared = await app.request("/form", {
      method: "POST",
      headers: { "content-type": type, "content-length": String(bytes.byteLength) },
      body: bytes,
    });
    await expect(declared.json()).resolves.toEqual({ name: "roof", size: 20_000 });
    const res = await app.request("/form", streamed(bytes, { "content-type": type }).init);
    await expect(res.json()).resolves.toEqual({ name: "roof", size: 20_000 });
  });

  it("refuses a streamed form over the limit", async () => {
    const { bytes, type } = await formBody(LIMIT * 20);
    const { init, counter } = streamed(bytes, { "content-type": type });
    expect((await app.request("/form", init)).status).toBe(422);
    expect(counter.read).toBeLessThan(12);
  });

  it("covers a route that reads its body as text, and leaves a request without one alone", async () => {
    const ok = await app.request("/raw/text", streamed(encode("signed body")).init);
    await expect(ok.json()).resolves.toEqual({ length: 11 });
    const res = await app.request("/raw/text", streamed(new Uint8Array(2 * MAX_JSON_BODY_BYTES)).init);
    expect(res.status).toBe(422);
    expect((await app.request("/raw/nothing")).status).toBe(200);
  });
});

it("reads a body with half an emoji in it as the rest of the text", async () => {
  const res = await app.request("/json", { method: "POST", body: String.raw`{"text":"On my way \ud83d"}` });
  await expect(res.json()).resolves.toEqual({ text: "On my way " });
});
