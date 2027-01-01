import { shot } from "./motion";
import type { Frame, Swing } from "./motion";
import type { createReceiver } from "./receiver";

function accelerated(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    failIfMajorPerformanceCaveat: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  // A software driver can accept failIfMajorPerformanceCaveat and still
  // take hundreds of milliseconds per draw.
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  if (
    ext &&
    /swiftshader|llvmpipe|basic render|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
  ) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  return gl;
}

/** The poster is always present. Allocate a drawing buffer only for a
 * visible receiver that is ready to draw, and retire it outside the shot. */
export function receiverLayer(
  canvas: HTMLCanvasElement,
  poster: HTMLImageElement,
  queue: () => void,
  signal: AbortSignal,
) {
  let renderer: ReturnType<typeof createReceiver> | undefined;
  let loading: AbortController | undefined;
  let unavailable = false;

  function release() {
    loading?.abort();
    loading = undefined;
    renderer?.dispose();
    renderer = undefined;
    if (canvas.width !== 1) canvas.width = 1;
    if (canvas.height !== 1) canvas.height = 1;
  }

  function retire() {
    unavailable = true;
    release();
    queue();
  }
  canvas.addEventListener("webglcontextlost", retire, { signal });

  async function prepare(portrait: boolean) {
    if (
      unavailable ||
      loading ||
      renderer ||
      signal.aborted ||
      typeof DecompressionStream === "undefined"
    ) {
      return;
    }
    const task = new AbortController();
    loading = task;
    try {
      await poster.decode();
      if (task.signal.aborted) return;
      // Network hints are absent on some browsers. A slow load of even
      // this small image is reason to skip the much larger optional mesh.
      const timing =
        poster.currentSrc && performance.getEntriesByName(poster.currentSrc, "resource").at(-1);
      if (timing && timing.duration > 1500) {
        unavailable = true;
        return;
      }
      const gl = accelerated(canvas);
      if (!gl) {
        unavailable = true;
        return;
      }
      const [module, response] = await Promise.all([
        import("./receiver"),
        fetch("/site/receiver-2.bin", { signal: task.signal, priority: "low" }),
      ]);
      if (task.signal.aborted) return;
      const mesh = await module.readMesh(response);
      if (task.signal.aborted) return;
      const font = getComputedStyle(canvas).getPropertyValue("--font-line").trim();
      renderer = module.createReceiver(gl, mesh, font, portrait);
      queue();
    } catch {
      // An offscreen request may start again. A failed driver or asset
      // should not trigger another attempt on every scroll.
      if (!task.signal.aborted) retire();
    } finally {
      if (loading === task) loading = undefined;
    }
  }

  return {
    prepare,
    release,
    retire,
    paint(frame: Frame, t: number, swing: Swing) {
      if (!renderer) return false;
      const { width, height } = frame;
      const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(2_500_000 / (width * height)));
      if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
      if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
      try {
        renderer.paint(shot(frame, t, swing), document.documentElement.classList.contains("dark"));
        return true;
      } catch {
        retire();
        return false;
      }
    },
  };
}
