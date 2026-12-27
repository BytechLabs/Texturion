import { Hono } from "hono";

import type { AppEnv } from "../context";
import { getEnv } from "../env";
import { isSignedLink } from "../public-links/signature";
import { contentDisposition, rendersInlineSafely } from "../storage/disposition";
import { FILE_LINK_PURPOSE, SIGNED_FILE_PATH, signedFile } from "../storage/files";

/**
 * Opens a stored file from its signed link, for as long as the link lasts.
 *
 * The files come from strangers, and this address is also the API's, so nothing
 * in one may run here: a type that isn't known to be safe is saved rather than
 * shown, whatever the link says.
 */
export const fileRoutes = new Hono<AppEnv>();

const HEADERS = {
  "Accept-Ranges": "bytes",
  "Access-Control-Allow-Origin": "*",
  "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

fileRoutes.get(`${SIGNED_FILE_PATH}:bucket/:path{.+}`, async (c) => {
  const env = getEnv(c.env);
  if (env.FILES === undefined) return c.notFound();

  const { bucket, path } = c.req.param();
  const key = `${bucket}/${path}`;
  const [until, signature = ""] = (c.req.query("token") ?? "").split(".");
  const isSigned = await isSignedLink(env, FILE_LINK_PURPOSE, signedFile(key, until), signature);
  if (!isSigned || !(Number(until) * 1000 > Date.now())) return c.text("This link has ended.", 400);

  // Each open costs a little, so one link can't be opened without end.
  const permit = await env.FILE_LINK_RATE_LIMITER?.limit({ key });
  if (permit?.success === false) return c.text("Opened too often. Try again in a minute.", 429);

  const wantsRange = c.req.header("Range") !== undefined;
  let file: R2ObjectBody | R2Object | null;
  try {
    file = await env.FILES.get(key, {
      onlyIf: c.req.raw.headers,
      ...(wantsRange ? { range: c.req.raw.headers } : {}),
    });
  } catch (error) {
    if (!wantsRange) throw error;
    // The part asked for isn't in the file.
    return c.body(null, 416, HEADERS);
  }
  if (file === null) return c.text("File not found.", 404);

  const headers = new Headers(HEADERS);
  const contentType = file.httpMetadata?.contentType;
  const saveAs = c.req.query("download");
  headers.set("Content-Type", contentType ?? "application/octet-stream");
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("ETag", file.httpEtag);
  headers.set(
    "Content-Disposition",
    saveAs === undefined && rendersInlineSafely(contentType)
      ? "inline"
      : contentDisposition("attachment", saveAs || path.slice(path.lastIndexOf("/") + 1)),
  );
  if (!("body" in file)) return new Response(null, { status: 304, headers });

  const start = /^bytes=(\d+)-/u.exec(c.req.header("Range") ?? "")?.[1];
  if (start !== undefined && Number(start) >= file.size) {
    await file.body.cancel();
    return c.body(null, 416, HEADERS);
  }
  const part = wantsRange ? partOf(file) : null;
  headers.set("Content-Length", String(part?.length ?? file.size));
  if (part === null) return new Response(file.body, { headers });
  headers.set(
    "Content-Range",
    `bytes ${part.offset}-${part.offset + part.length - 1}/${file.size}`,
  );
  return new Response(file.body, { status: 206, headers });
});

/** Which bytes R2 sent, or null for all of them. */
function partOf(file: R2ObjectBody): { offset: number; length: number } | null {
  const { range } = file;
  if (range === undefined) return null;
  if ("suffix" in range) {
    const length = Math.min(range.suffix, file.size);
    return { offset: file.size - length, length };
  }
  const offset = range.offset ?? 0;
  return { offset, length: range.length ?? file.size - offset };
}
