/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Exchange } from "./exchange";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

function earlyClick() {
  // The link can be clicked before either browser observer reports its first size.
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 });
  let measure!: () => void;
  let enter!: () => void;
  vi.stubGlobal("ResizeObserver", class extends ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      measure = () => callback([], this);
    }
  });
  vi.stubGlobal("IntersectionObserver", class extends IntersectionObserver {
    constructor(callback: IntersectionObserverCallback) {
      super(callback);
      enter = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], this);
    }
  });
  vi.stubGlobal("innerHeight", 720);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1280, 720));
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const ui = render(
    <Exchange>
      <section data-opening="">
        <a href="#see-it-work">See it work</a>
        <div data-mount=""><picture /></div>
      </section>
      <section data-calls="" tabIndex={-1} />
    </Exchange>,
  );
  fireEvent.click(ui.getByRole("link"));
  expect(location.hash).toBe("#see-it-work");
  measure();
  enter();
  return { measure, scroll };
}

it("finishes an early request to see the phones across initial and later measurements", () => {
  const { measure, scroll } = earlyClick();
  vi.advanceTimersByTime(400);
  measure();
  vi.advanceTimersByTime(900);
  expect(scroll).toHaveBeenLastCalledWith({ top: 720, behavior: "instant" });
});

it("leaves scrolling to the visitor after wheel input, even if the artwork resizes", () => {
  const { measure, scroll } = earlyClick();
  vi.advanceTimersByTime(400);
  expect(scroll).toHaveBeenCalled();
  fireEvent.wheel(window);
  scroll.mockClear();
  measure();
  vi.advanceTimersByTime(900);
  expect(scroll).not.toHaveBeenCalled();
});

it("keeps a fallback through a failed download and a rotation without an error event", async () => {
  vi.stubGlobal("navigator", { hardwareConcurrency: 1 });
  let resized!: () => void;
  vi.stubGlobal("ResizeObserver", class extends ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      resized = () => callback([], this);
    }
  });
  const ui = render(
    <Exchange>
      <div data-mount="">
        <picture>
          <source
            media="(max-aspect-ratio: 1/1)"
            type="image/avif"
            data-webp="/tall.webp"
            srcSet="/tall-small.avif 496w, /tall.avif 960w"
          />
          <source type="image/avif" data-webp="/wide.webp" srcSet="/wide.avif 1040w" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/wide.webp" alt="" />
        </picture>
      </div>
    </Exchange>,
  );
  const picture = ui.container.querySelector("picture")!;
  const image = picture.querySelector("img")!;
  const [tall, wide] = picture.querySelectorAll("source");
  const complete = vi.spyOn(image, "complete", "get").mockReturnValue(true);
  const src = vi.spyOn(image, "currentSrc", "get");
  const width = vi.spyOn(image, "naturalWidth", "get").mockReturnValue(0);
  src.mockReturnValue("https://example.org/tall-small.avif");
  fireEvent.error(image);
  expect(tall.srcset).toBe("/tall.webp");
  expect(tall.type).toBe("image/webp");
  expect(tall.media).toBe("(max-aspect-ratio: 1/1)");
  expect(wide.srcset).toBe("/wide.avif 1040w");
  expect(wide.media).toBe("");
  src.mockReturnValue("https://example.org/tall.webp");
  fireEvent.error(image);
  expect(picture.dataset.ready).toBeUndefined();
  // Chromium may only reject decode() when reselecting a source on resize.
  src.mockReturnValue("https://example.org/wide.avif");
  complete.mockReturnValue(false);
  vi.spyOn(image, "decode").mockImplementation(async () => {
    complete.mockReturnValue(true);
    throw new DOMException("Bad image", "EncodingError");
  });
  resized();
  await waitFor(() => expect(wide.srcset).toBe("/wide.webp"));
  src.mockReturnValue("https://example.org/wide.webp");
  width.mockReturnValue(1040);
  fireEvent.load(image);
  expect(picture.dataset.ready).toBe("");
});
