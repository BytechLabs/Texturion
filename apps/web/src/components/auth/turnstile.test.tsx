// @vitest-environment happy-dom

import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import type { RefObject } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stubTurnstile } from "@/test/turnstile";

import { Turnstile } from "./turnstile";
import type { TurnstileHandle } from "./turnstile";

let widget: ReturnType<typeof stubTurnstile>;

beforeEach(() => {
  widget = stubTurnstile();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete window.turnstile;
});

async function mount() {
  const ref = createRef<TurnstileHandle>();
  await act(async () => { render(<Turnstile ref={ref} siteKey="key" />); });
  return ref;
}

/** Presses the form's button: asks for a token without waiting for it. */
async function press(handle: RefObject<TurnstileHandle | null>) {
  const answered = vi.fn();
  await act(async () => { void handle.current!.takeToken().then(answered); });
  return answered;
}

it("hands over a token that is already there, once", async () => {
  const handle = await mount();
  await widget.pass("first");
  await expect(press(handle)).resolves.toHaveBeenCalledExactlyOnceWith("first");

  const again = await press(handle);
  expect(again).not.toHaveBeenCalled();
  await widget.pass("second");
  expect(again).toHaveBeenCalledExactlyOnceWith("second");
});

it("says nothing until somebody is waiting on it", async () => {
  const handle = await mount();
  expect(screen.queryByRole("status")).toBeNull();

  const answered = await press(handle);
  expect(screen.getByRole("status").textContent).toContain("security check");
  await widget.pass("token");
  expect(answered).toHaveBeenCalledExactlyOnceWith("token");
  expect(screen.queryByRole("status")).toBeNull();
});

it("waits as long as it takes once the visitor has something to do", async () => {
  vi.useFakeTimers();
  const handle = await mount();
  const answered = await press(handle);
  await act(async () => { widget.latest()["before-interactive-callback"](); });
  expect(screen.getByRole("status").textContent).toContain("Complete the check above");

  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(answered).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("releases the button and says why when the check fails or stalls", async () => {
  vi.useFakeTimers();
  const handle = await mount();
  const failed = await press(handle);
  await act(async () => { widget.latest()["error-callback"](); });
  expect(failed).toHaveBeenCalledExactlyOnceWith(null);
  expect(screen.getByRole("alert").textContent).toContain("didn't finish");

  const stalled = await press(handle);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(widget.render).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
  expect(stalled).toHaveBeenCalledExactlyOnceWith(null);
  expect(screen.getByRole("alert")).toBeInstanceOf(Element);
});

it("never hands over an expired token", async () => {
  const handle = await mount();
  await widget.pass("old");
  await act(async () => { widget.latest()["expired-callback"](); });
  const answered = await press(handle);
  expect(answered).not.toHaveBeenCalled();
});
