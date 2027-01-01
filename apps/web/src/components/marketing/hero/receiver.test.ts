import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { readMesh } from "./receiver";

describe("compressed receiver geometry", () => {
  it("restores the shell and keeps every triangle inside the vertex buffer", async () => {
    const data = await readFile("public/site/receiver-2.bin");
    const mesh = await readMesh(new Response(new Uint8Array(data)));
    const count = new DataView(mesh).getUint32(0, true);
    const triangles = new Uint16Array(mesh, 4 + 12 * count);
    expect(count).toBe(18_422);
    expect(triangles).toHaveLength(34_120 * 3);
    expect(triangles.every((index) => index < count)).toBe(true);
    expect(data.byteLength).toBeLessThan(mesh.byteLength / 2);
  });

  it("rejects a partial response before allocating a vertex buffer", async () => {
    const incomplete = deflateSync(Uint8Array.of(8, 0, 0, 0, 1, 2, 3));
    await expect(readMesh(new Response(new Uint8Array(incomplete)))).rejects.toThrow(
      "Invalid receiver",
    );
    await expect(readMesh(new Response(null, { status: 404 }))).rejects.toThrow("unavailable");
  });
});
