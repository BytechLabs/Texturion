import { describe, expect, it, vi } from "vitest";

import { signLink } from "../public-links/signature";
import { FILE_LINK_PURPOSE, SIGNED_FILE_PATH, signedFile } from "../storage/files";
import { completeEnv } from "../test/support";
import { fileRoutes } from "./files";

const KEY = "attachments/a/b.png";
const SIZE = 10;

/** R2 as the Workers runtime has it, where a part always names all three. */
const get = vi.fn(async (_key: string, options: R2GetOptions) => {
  const asked = (options.range as Headers | undefined)?.get("Range");
  const [, from, to] = /^bytes=(\d*)-(\d*)$/u.exec(asked ?? "") ?? [];
  return {
    size: SIZE,
    httpEtag: '"tag"',
    httpMetadata: { contentType: "image/png" },
    body: new Blob(["0123456789"]).stream(),
    range: {
      offset: asked === undefined ? 0 : Number(from),
      length: asked === undefined ? SIZE : Number(to) - Number(from) + 1,
      suffix: undefined,
    },
  };
});

async function open(headers: Record<string, string> = {}, seconds = 300): Promise<Response> {
  const env = { ...completeEnv(), SUPABASE_URL: "https://api.loonext.com", FILES: { get, put: vi.fn() } };
  const until = String(Math.floor(Date.now() / 1000) + seconds);
  const signature = await signLink(env as never, FILE_LINK_PURPOSE, signedFile(KEY, until));
  const url = `${SIGNED_FILE_PATH}${KEY}?token=${until}.${signature}`;
  return fileRoutes.request(url, { headers }, env);
}

describe("opening a file", () => {
  it("says which part it sends", async () => {
    const response = await open({ Range: "bytes=2-5" });
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(response.headers.get("Content-Length")).toBe("4");
  });

  it.each(["bytes=0-1,4-5", "bytes=", "lines=1-2"])("sends the whole file for %j", async (Range) => {
    const response = await open({ Range });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Range")).toBeNull();
  });

  it("asks R2 only about a tag it can read", async () => {
    await open({ "If-None-Match": "garbage" });
    expect(get.mock.lastCall?.[1].onlyIf).toBeUndefined();
    await open({ "If-None-Match": '"tag"' });
    expect(get.mock.lastCall?.[1].onlyIf).toBeInstanceOf(Headers);
  });

  it("lets a browser keep it no longer than the link lasts", async () => {
    const response = await open({}, 60);
    const age = Number(/max-age=(\d+)$/u.exec(response.headers.get("Cache-Control") ?? "")?.[1]);
    expect(age).toBeGreaterThan(50);
    expect(age).toBeLessThanOrEqual(60);
  });
});
