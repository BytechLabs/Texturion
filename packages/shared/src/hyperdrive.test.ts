import { join } from "node:path";

import { describe, expect, it } from "vitest";

const OPS = join(import.meta.dirname, "..", "..", "..", "scripts", "ops");

const { hyperdriveProblem } = (await import(join(OPS, "verify-hyperdrive.mjs"))) as {
  hyperdriveProblem: (config: {
    caching?: { disabled: boolean };
    mtls?: { sslmode: string };
    origin_connection_limit?: number;
  }) => string | null;
};

describe("the Hyperdrives a release goes out with", () => {
  it("never cache, always check the certificate and open few connections", () => {
    const good = { caching: { disabled: true }, mtls: { sslmode: "verify-full" }, origin_connection_limit: 12 };
    expect(hyperdriveProblem(good)).toBeNull();
    expect(hyperdriveProblem({ ...good, caching: { disabled: false } })).toBe("caches answers");
    expect(hyperdriveProblem({ ...good, caching: undefined })).toBe("caches answers");
    expect(hyperdriveProblem({ ...good, mtls: { sslmode: "require" } })).toMatch(/certificate/);
    expect(hyperdriveProblem({ ...good, origin_connection_limit: 40 })).toMatch(/connections/);
    expect(hyperdriveProblem({ ...good, origin_connection_limit: undefined })).toMatch(/connections/);
  });
});
