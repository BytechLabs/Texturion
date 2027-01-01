/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from "vitest";

import { restingAngle } from "./motion";
import { receiverLayer } from "./receiver-layer";

const renderer = vi.hoisted(() => ({ paint: vi.fn(), dispose: vi.fn() }));
vi.mock("./receiver", () => ({
  createReceiver: () => renderer,
  readMesh: (response: Response) => response.arrayBuffer(),
}));

const frame = {
  width: 3840,
  height: 2160,
  portrait: false,
  initial: { ...restingAngle(false), cx: 0.5, cy: 0.5, w: 480 },
};
const rest = { x: 0, y: 0 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function scene(software = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const poster = document.createElement("img");
  vi.spyOn(poster, "decode").mockResolvedValue(undefined);
  const loseContext = vi.fn();
  const getContext = vi.fn().mockReturnValue({
    getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext } : {}),
    getParameter: () => (software ? "SwiftShader" : "GPU"),
  });
  canvas.getContext = getContext;
  const download = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: () => new ArrayBuffer(12) });
  vi.stubGlobal("fetch", download);
  vi.stubGlobal("devicePixelRatio", 3);
  const controller = new AbortController();
  const layer = receiverLayer(canvas, poster, vi.fn(), controller.signal);
  return { canvas, poster, layer, getContext, download, loseContext };
}

describe("the optional live receiver", () => {
  it("does not allocate a context while its still image is pending or after leaving", async () => {
    const { layer, getContext, poster, download } = scene();
    let finish!: () => void;
    vi.mocked(poster.decode).mockImplementationOnce(() =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const pending = layer.prepare(false);
    expect(getContext).not.toHaveBeenCalled();
    layer.release();
    finish();
    await pending;
    expect(getContext).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it("does not start the renderer if its poster took a long time to load", async () => {
    const { layer, getContext, poster, download } = scene();
    Object.defineProperty(poster, "currentSrc", { value: "https://example.org/line.avif" });
    vi.spyOn(performance, "getEntriesByName").mockReturnValue([{ duration: 2000 } as PerformanceEntry]);
    await layer.prepare(false);
    expect(getContext).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it("leaves the still alone when native decompression is unavailable", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    const { layer, getContext, download } = scene();
    await layer.prepare(false);
    expect(getContext).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it("avoids geometry and shaders on software rendering even when WebGL reports success", async () => {
    const { layer, download, loseContext, getContext } = scene(true);
    await layer.prepare(false);
    await layer.prepare(false);
    expect(loseContext).toHaveBeenCalledOnce();
    expect(getContext).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
    expect(layer.paint(frame, 0, rest)).toBe(false);
  });

  it("aborts a pending request when offscreen and can start again on return", async () => {
    const { layer, download } = scene();
    let signal!: AbortSignal;
    download.mockImplementationOnce((_url: string, options: RequestInit) => {
      signal = options.signal!;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("out of view")));
      });
    });
    const first = layer.prepare(false);
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
    layer.release();
    await first;
    expect(signal.aborted).toBe(true);
    expect(layer.paint(frame, 0, rest)).toBe(false);
    await layer.prepare(false);
    expect(layer.paint(frame, 0, rest)).toBe(true);
    layer.release();
  });

  it("caps a large viewport, releases the buffer, and retires a lost context", async () => {
    const { layer, canvas, download } = scene();
    await layer.prepare(false);
    expect(canvas.width * canvas.height).toBe(1);
    expect(layer.paint(frame, 0, rest)).toBe(true);
    expect(canvas.width * canvas.height).toBeLessThan(2_503_000);
    expect(renderer.paint).toHaveBeenCalledOnce();
    layer.release();
    expect(canvas.width * canvas.height).toBe(1);
    expect(renderer.dispose).toHaveBeenCalledOnce();
    await layer.prepare(false);
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(layer.paint(frame, 0, rest)).toBe(false);
    await layer.prepare(false);
    expect(download).toHaveBeenCalledTimes(2);
    expect(renderer.dispose).toHaveBeenCalledTimes(2);
  });
});
