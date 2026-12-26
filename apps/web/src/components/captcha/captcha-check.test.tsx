/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it } from "vitest";

import { captchaCopy } from "@/i18n/marketing/captcha";
import { stubTurnstile } from "@/test/turnstile";

import { CaptchaCheck } from "./captcha-check";
import type { TurnstileHandle } from "./captcha-check";

afterEach(() => {
  cleanup();
  delete window.turnstile;
});

it("says when the script cannot load, and runs again on the next press", async () => {
  const ref = createRef<TurnstileHandle>();
  render(<CaptchaCheck ref={ref} siteKey="site-key" action="contact" labels={{ ...captchaCopy("fr-CA"), failed: "Not signed in" }} />);
  document.head.querySelector("script[src*='turnstile']")?.dispatchEvent(new Event("error"));
  expect((await screen.findByRole("alert")).textContent).toBe("Not signed in");

  const turnstile = stubTurnstile();
  let token: Promise<string | null> | undefined;
  await act(async () => { token = ref.current?.takeToken(); });
  expect(screen.queryByRole("alert")).toBeNull();
  await turnstile.pass("token-1");
  await expect(token).resolves.toBe("token-1");
});

it("leaves a failure to the form when the form has words of its own", async () => {
  const turnstile = stubTurnstile();
  const ref = createRef<TurnstileHandle>();
  render(<CaptchaCheck ref={ref} siteKey="site-key" labels={captchaCopy()} />);
  await act(async () => {});
  let token: Promise<string | null> | undefined;
  await act(async () => { token = ref.current?.takeToken(); });
  await act(async () => { turnstile.latest()["error-callback"](); });
  await expect(token).resolves.toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});
