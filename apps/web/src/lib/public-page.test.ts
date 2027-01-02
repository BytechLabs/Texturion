import { afterEach, describe, expect, it, vi } from "vitest";

import { customerPageMetadata, publicPageLoader, readerLocale } from "./public-page";

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_API_URL: "https://api.example.test/" } }));
const asked = vi.hoisted(() => ({ language: "fr-CA,fr;q=0.9,en;q=0.5" }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers({ "accept-language": asked.language })) }));

afterEach(() => vi.unstubAllGlobals());

const answer = (response: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(response));

describe("the pages behind a texted link (D358)", () => {
  it("tells a dead link from a server that didn't answer", async () => {
    const load = publicPageLoader<{ ok: boolean }>("q");
    answer(() => Promise.resolve(Response.json({ ok: true })));
    await expect(load("a")).resolves.toEqual({ ok: true });
    answer(() => Promise.resolve(new Response(null, { status: 404 })));
    await expect(load("b")).resolves.toBeNull();
    answer(() => Promise.resolve(new Response(null, { status: 500 })));
    await expect(load("c")).resolves.toBe("down");
    vi.spyOn(console, "error").mockReturnValue();
    answer(() => Promise.reject(new TypeError("fetch failed")));
    await expect(load("d")).resolves.toBe("down");
  });

  it("names the business in the title, and leaves our name and words out", () => {
    const metadata = customerPageMetadata("en", "quotes.customerPageTitle", { title: "quotes.quoteFrom", business: "Apex Plumbing" });
    expect(metadata).toMatchObject({
      title: { absolute: "Quote from Apex Plumbing" }, description: null, manifest: null, appleWebApp: null,
      robots: { index: false },
    });
    expect(JSON.stringify(metadata)).not.toMatch(/loonext|favicon/i);
  });

  it("speaks the reader's language when no link says whose it is", async () => {
    await expect(readerLocale()).resolves.toBe("fr-CA");
  });
});
