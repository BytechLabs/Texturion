import { act } from "@testing-library/react";
import { vi } from "vitest";

type RenderOptions = Parameters<NonNullable<Window["turnstile"]>["render"]>[1];

/** Stands in for Cloudflare's script; `latest()` is the newest widget's callbacks. */
export function stubTurnstile() {
  const render = vi.fn((_container: HTMLElement, _options: RenderOptions) => "widget");
  window.turnstile = { render, remove: vi.fn() };
  return {
    render,
    latest: () => render.mock.lastCall![1],
    pass: (token: string) => act(async () => { render.mock.lastCall![1].callback(token); }),
  };
}
