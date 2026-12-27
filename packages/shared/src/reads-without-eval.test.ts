import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The website's script policy refuses `new Function`, and reports each try
 * (apps/web/src/env.ts). A zod object tries it once when it is made. So reading
 * this package must make none: a module builds its zod objects when they are
 * first used, which on the website is after the page has switched the try off.
 */
describe("reading the package", () => {
  const RealFunction = globalThis.Function;

  afterEach(() => {
    globalThis.Function = RealFunction;
  });

  it("makes nothing that tries to build code from text", async () => {
    const tries: string[] = [];
    globalThis.Function = new Proxy(RealFunction, {
      construct(target, args: string[]) {
        tries.push(args.join(", "));
        return Reflect.construct(target, args) as object;
      },
    });
    vi.resetModules();
    const shared = await import("./index");

    expect(tries).toEqual([]);
    // The trap works: the first use of a list does try, where nothing has switched it off.
    expect(shared.appLimitProblems(shared.APP_LIMITS)).toEqual([]);
    expect(tries.length).toBeGreaterThan(0);
  });
});
