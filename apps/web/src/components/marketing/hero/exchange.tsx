"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { watchExperience } from "./experience";
import type { Experience } from "./experience";
import { clamp, compose, posterShot, restingAngle, REVEAL_COMPLETE } from "./motion";
import type { Frame } from "./motion";
import { receiverLayer } from "./receiver-layer";
import styles from "./hero.module.css";

function direct(root: HTMLDivElement, depth: boolean) {
  const stage = root.querySelector<HTMLElement>("[data-stage]")!;
  const front = stage.querySelector<HTMLElement>("[data-opening]")!;
  const calls = stage.querySelector<HTMLElement>("[data-calls]")!;
  const mount = stage.querySelector<HTMLElement>("[data-mount]")!;
  const poster = mount.querySelector("picture")!;
  const canvas = stage.querySelector("canvas")!;
  const portrait = matchMedia("(max-aspect-ratio:1/1)");
  const theme = matchMedia("(prefers-color-scheme: dark)");
  const controller = new AbortController();
  const { signal } = controller;
  const aim = { x: 0, y: 0 };
  const swing = { x: 0, y: 0 };
  const velocity = { x: 0, y: 0 };
  let last = 0;
  let raf = 0;
  let progress = -1;
  const layer = depth ? receiverLayer(canvas, poster.querySelector("img")!, queue, signal) : undefined;
  let inView = false;
  let visible = false;
  let idle = 0;
  let queuedAt = 0;
  let lateFrames = 0;
  let responsive = depth;
  let frame: Frame;
  let passage: { start: number; from: number; reelTop: number } | undefined;

  function queue() {
    if (raf || !visible || root.dataset.play === undefined) return;
    queuedAt = performance.now();
    raf = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    // Real frame delivery matters more than advertised CPU or memory.
    // Ignore gaps between gestures and a single late frame during startup.
    if (responsive && raf) {
      lateFrames = now - queuedAt > 50 ? lateFrames + 1 : 0;
      if (lateFrames >= 4) {
        responsive = false;
        layer?.retire();
        swing.x = 0;
        swing.y = 0;
      }
    }
    raf = 0;
    if (passage) {
      const { start, from, reelTop } = passage;
      const to = reelTop + frame.height;
      const time = clamp((now - start) / 1160);
      const distance = (1 - Math.cos(Math.PI * time)) / 2;
      window.scrollTo({ top: from + distance * (to - from), behavior: "instant" });
      if (time < 1) queue();
      else passage = undefined;
    }
    const t = clamp(-root.getBoundingClientRect().top / frame.height);
    const leaving = progress < REVEAL_COMPLETE && t >= REVEAL_COMPLETE;
    if (progress !== t) {
      for (const [key, value] of Object.entries(compose(frame, t))) stage.style.setProperty(key, value);
      stage.toggleAttribute("data-away", t > 0.2);
      stage.toggleAttribute("data-inside", t >= REVEAL_COMPLETE);
      progress = t;
    }
    if (leaving) release();
    if (t >= REVEAL_COMPLETE) return;
    if (t === 0) prepare();
    if (responsive) {
      spring(now);
    }
    const rendered = layer?.paint(frame, t, swing) ?? false;
    stage.toggleAttribute("data-render", rendered);
    if (!rendered) poster.style.setProperty("--swing", posterShot(frame, t, swing));
  }

  function spring(now: number) {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    // A damped spring only runs in response to a gesture or the short arrival.
    for (const key of ["x", "y"] as const) {
      velocity[key] += ((aim[key] - swing[key]) * 88 - velocity[key] * 12) * dt;
      swing[key] += velocity[key] * dt;
      if (Math.abs(velocity[key]) + 0.8 * Math.abs(aim[key] - swing[key]) > 0.002) queue();
      else swing[key] = aim[key];
    }
  }

  // Decode and paint the still first. A fast swipe should not start the
  // renderer underneath the next section, nor should a background tab.
  function prepare() {
    if (!layer || !visible || !responsive || idle || progress !== 0 || passage) return;
    const start = () => {
      if (visible && !passage && progress === 0) void layer.prepare(frame.portrait);
      else idle = 0;
    };
    idle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(start, { timeout: 1200 })
      : window.setTimeout(start, 120);
  }

  function release() {
    if (idle) {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      idle = 0;
    }
    layer?.release();
    delete stage.dataset.render;
  }

  function measure() {
    cancelAnimationFrame(raf);
    raf = 0;
    const opening = front.getBoundingClientRect();
    const box = mount.getBoundingClientRect();
    const { width, height } = opening;
    const small = portrait.matches;
    const compact = frame?.portrait !== small;
    if (compact) release();
    frame = {
      width,
      height,
      portrait: small,
      initial: {
        ...restingAngle(small),
        w: (width * (small ? 256 : 192)) / box.width,
        cx: (box.left - opening.left + box.width / 2) / width,
        cy: (box.top - opening.top + box.height * (small ? 0.625 : 2 / 3)) / height,
      },
    };
    const fits = height <= window.innerHeight + 1 && calls.offsetHeight <= height + 1;
    root.toggleAttribute("data-play", fits);
    progress = -1;
    // The first ResizeObserver callback can arrive after a click. Keep the
    // requested move through remeasurement while the two scenes still fit.
    if (!fits) {
      reset();
      return;
    }
    draw(performance.now());
  }

  function reset() {
    cancelPassage();
    release();
    delete root.dataset.play;
    delete stage.dataset.away;
    delete stage.dataset.inside;
    stage.removeAttribute("style");
    poster.removeAttribute("style");
  }

  function follow(event: PointerEvent) {
    if (!responsive || !visible || passage || progress > 0.36 || event.pointerType !== "mouse") return;
    aim.x = (event.clientX / frame.width) * 2 - 1;
    aim.y = (event.clientY / frame.height) * 2 - 1;
    queue();
  }
  function relax() {
    aim.x = 0;
    aim.y = 0;
    queue();
  }
  // Only animate an explicit request to watch the transition. Native
  // scrolling always has priority, including in the middle of the move.
  function cancelPassage() {
    passage = undefined;
  }
  function explore(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      root.dataset.play === undefined
    ) {
      return;
    }
    event.preventDefault();
    const hash = "#see-it-work";
    if (location.hash !== hash) window.history.pushState(null, "", hash);
    const from = window.scrollY;
    calls.focus({ preventScroll: true });
    relax();
    passage = {
      start: performance.now(),
      from,
      reelTop: from + root.getBoundingClientRect().top,
    };
    queue();
  }
  function navigate(event: FocusEvent) {
    const { target } = event;
    if (
      target === calls ||
      !(target instanceof HTMLElement) ||
      !target.matches(":focus-visible") ||
      root.dataset.play === undefined
    ) {
      return;
    }
    cancelPassage();
    const second = calls.contains(target);
    const { top } = root.getBoundingClientRect();
    const position = clamp(-top / frame.height);
    if (second ? position < 0.94 : position > 0.02) {
      window.scrollBy({
        top: top + (second ? frame.height : 0),
        behavior: "instant",
      });
    }
    // Reveal the newly focused link before the browser paints its outline.
    // Waiting for the scroll event can leave it behind the previous scene.
    cancelAnimationFrame(raf);
    draw(performance.now());
  }

  function visibility() {
    visible = inView && !document.hidden;
    if (visible) {
      queue();
      if (root.dataset.play !== undefined) prepare();
    } else {
      cancelPassage();
      cancelAnimationFrame(raf);
      raf = 0;
      release();
    }
  }
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    visibility();
  });
  document.addEventListener("visibilitychange", visibility, { signal });
  const sizes = new ResizeObserver(measure);
  sizes.observe(front);
  sizes.observe(calls);
  sizes.observe(mount);
  observer.observe(root);
  for (const name of ["touchstart", "pointerdown", "keydown", "wheel", "popstate"]) {
    window.addEventListener(name, cancelPassage, { signal, passive: true });
  }
  stage
    .querySelector<HTMLAnchorElement>('a[href="#see-it-work"]')!
    .addEventListener("click", explore, { signal });
  window.addEventListener("scroll", queue, { signal, passive: true });
  if (depth) {
    window.addEventListener("pointermove", follow, { signal, passive: true });
    root.addEventListener("pointerleave", relax, { signal });
  }
  root.addEventListener("focusin", navigate, { signal });
  portrait.addEventListener("change", measure, { signal });
  theme.addEventListener("change", queue, { signal });
  if (depth && window.scrollY < 2 && performance.now() < 1800) {
    swing.x = portrait.matches ? 0.83 : -1.33;
    swing.y = -1;
  }
  measure();
  return () => {
    controller.abort();
    observer.disconnect();
    sizes.disconnect();
    cancelAnimationFrame(raf);
    reset();
  };
}

// A supported AVIF that fails to decode will not automatically fall back
// to the WebP in a <picture>. Handle failures before and after hydration.
function watchPoster(root: HTMLElement) {
  const picture = root.querySelector<HTMLPictureElement>("[data-mount] picture");
  const image = picture?.querySelector("img");
  if (!picture || !image) return;
  const update = () => {
    if (!image.isConnected || !image.complete) return;
    picture.toggleAttribute("data-ready", image.naturalWidth > 0);
    if (!image.naturalWidth && image.currentSrc.endsWith(".avif")) {
      // WebKit can start a download after each change to a media query.
      // Swap only the failed source so the other camera stays available.
      const path = new URL(image.currentSrc).pathname;
      for (const source of picture.querySelectorAll<HTMLSourceElement>("source[data-webp]")) {
        if (!source.srcset.includes(path)) continue;
        source.srcset = source.dataset.webp!;
        source.type = "image/webp";
        break;
      }
    }
  };
  // After a rotation or colour scheme change Chromium can reject decode()
  // without firing error. A settled image needs no further decoding work.
  const checkSource = () => {
    if (image.complete) update();
    else void image.decode().catch(() => undefined).then(update);
  };
  const sizes = new ResizeObserver(checkSource);
  const theme = matchMedia("(prefers-color-scheme: dark)");
  sizes.observe(image);
  theme.addEventListener("change", checkSource);
  image.addEventListener("load", update);
  image.addEventListener("error", update);
  update();
  return () => {
    sizes.disconnect();
    theme.removeEventListener("change", checkSource);
    image.removeEventListener("load", update);
    image.removeEventListener("error", update);
  };
}

function startExchange(root: HTMLDivElement) {
  const releasePoster = watchPoster(root);
  let current: Experience | undefined;
  let stop: (() => void) | undefined;
  const unwatch = watchExperience((mode) => {
    if (mode === current) return;
    stop?.();
    current = mode;
    root.toggleAttribute("data-still", mode === "still");
    stop = mode === "still" ? undefined : direct(root, mode === "depth");
  });
  return () => {
    unwatch();
    releasePoster?.();
    stop?.();
  };
}

export function Exchange({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => startExchange(ref.current!), []);
  return (
    <div ref={ref} data-exchange="" className={styles.reel}>
      <div data-stage="" className={styles.stage}>
        {children}
        <canvas width="1" height="1" className={styles.canvas} aria-hidden="true" />
      </div>
    </div>
  );
}
