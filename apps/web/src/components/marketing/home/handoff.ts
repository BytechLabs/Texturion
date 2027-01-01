import { watchExperience } from "../hero/experience";
import { clamp } from "../hero/motion";

// Both the phone and the caption are the same native anchor. Enhance a
// deliberate click only. Normal scrolling and direct URLs show the app.
export function onHandoff(sample: HTMLElement, reset: () => void) {
  const inbox = sample.closest<HTMLElement>("#inbox");
  const link = document.querySelector<HTMLAnchorElement>('[data-handoff][href="#inbox"]');
  if (!inbox || !link) return;
  let cancel: (() => void) | undefined;
  let still = false;
  const unwatch = watchExperience((mode) => {
    still = mode === "still";
    if (still) cancel?.();
  });

  const begin = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }

    cancel?.();
    reset();
    if (still || !sample.animate) return;
    event.preventDefault();
    if (location.hash !== link.hash) window.history.pushState(null, "", link.hash);
    inbox.focus({ preventScroll: true });

    const controller = new AbortController();
    const { signal } = controller;
    const played: Animation[] = [];
    const from = window.scrollY;
    let frame = 0;
    let timer = 0;
    let finish = 0;
    link.dataset.answer = "";

    // Resolve layout after React restores the example that matches the caller.
    frame = requestAnimationFrame(() => {
      const stage = inbox.getBoundingClientRect();
      const pair = sample.getBoundingClientRect();
      const prompt = document.querySelector<HTMLElement>(".frcc-bar");
      const height = window.innerHeight - (prompt?.offsetHeight ?? 0);
      const pad = Math.min(height * 0.025, 26);
      const heading = inbox.querySelector("h2")!.getBoundingClientRect();
      const intro = inbox.querySelector("p")!.getBoundingClientRect();
      const switcher = inbox.querySelector("[aria-controls]")!.parentElement!.getBoundingClientRect();
      const needed = pair.bottom + pad - height;
      // Fit the heading and the exchange when possible. On a short phone
      // start at a complete line and keep the three view controls visible.
      let offset = Math.max(stage.top, needed);
      if (needed > heading.top - 10) {
        if (intro.height && intro.top >= heading.bottom) {
          offset = needed <= intro.top - 8 ? intro.top - 8 : switcher.top - 4;
        } else {
          offset = Math.min(heading.top, switcher.top) - 10;
        }
      }
      // Count from the frame that paints the answer. On a busy device
      // resolving the two conversations can delay this frame after a tap.
      const departure = performance.now() + 530;
      const travel = (now: number) => {
        const t = clamp((now - departure) / 1040);
        const ease = t ** 3 * (10 + t * (6 * t - 15));
        window.scrollTo({ top: from + ease * offset, behavior: "instant" });
        if (t < 1) frame = requestAnimationFrame(travel);
      };
      timer = window.setTimeout(
        () => {
          frame = requestAnimationFrame(travel);
        },
        Math.max(0, departure - performance.now()),
      );

      // Each shared beat has the same time on both screens. The private
      // note exists only in the team's conversation.
      const delays = [730, 965, 1230, 1550, 2100];
      for (const item of sample.querySelectorAll<HTMLElement>("[data-beat]")) {
        const delay = delays[Number(item.dataset.beat)];
        played.push(
          item.animate(
            [
              { opacity: 0, transform: "translateY(1.25em) scale(0.97)" },
              { opacity: 1, transform: "none" },
            ],
            {
              duration: 445,
              delay: Math.max(0, departure + delay - performance.now()),
              fill: "backwards",
              easing: "cubic-bezier(.16,.74,.25,1)",
            },
          ),
        );
      }
      finish = window.setTimeout(() => cancel?.(), Math.max(0, departure + 2650 - performance.now()));
    });

    cancel = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.clearTimeout(finish);
      for (const animation of played) animation.cancel();
      delete link.dataset.answer;
    };
    for (const name of ["pointerdown", "touchstart", "wheel", "keydown", "popstate"]) {
      window.addEventListener(name, cancel, { passive: true, signal });
    }
  };
  link.addEventListener("click", begin);
  return () => {
    unwatch();
    cancel?.();
    link.removeEventListener("click", begin);
  };
}
