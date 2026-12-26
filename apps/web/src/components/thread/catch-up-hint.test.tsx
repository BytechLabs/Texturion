/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CatchUpHint } from "./catch-up-hint";

afterEach(cleanup);

function renderHint() {
  const handlers = { onRecap: vi.fn(), onNotNow: vi.fn(), returnFocus: vi.fn() };
  render(<CatchUpHint {...handlers} />);
  return handlers;
}

/**
 * #716: the composer's catch-up offer. The hook decides when it shows
 * (`use-catch-up.test.tsx`); this is what the line itself must do.
 */
describe(CatchUpHint, () => {
  it("is announced, and its two answers are real buttons", () => {
    renderHint();
    expect(screen.getByRole("button", { name: "Catch me up" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Not now" })).toBeInstanceOf(Element);
  });

  it("says what it does before it is pressed, since pressing it is what costs", () => {
    renderHint();
    expect(screen.getByRole("button", { name: "Catch me up" }).getAttribute("title")).toBe(
      "Lou reads the recent messages",
    );
  });

  it("asks when it is pressed and goes away on Not now", () => {
    const handlers = renderHint();
    fireEvent.click(screen.getByRole("button", { name: "Catch me up" }), { detail: 1 });
    expect(handlers.onRecap).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }), { detail: 1 });
    expect(handlers.onNotNow).toHaveBeenCalledOnce();
  });

  it("dismisses on Escape from inside it, and hands focus back", () => {
    const handlers = renderHint();
    fireEvent.keyDown(screen.getByRole("button", { name: "Not now" }), { key: "Escape" });
    expect(handlers.onNotNow).toHaveBeenCalledOnce();
    expect(handlers.onRecap).not.toHaveBeenCalled();
    expect(handlers.returnFocus).toHaveBeenCalledOnce();
  });

  /**
   * The button that held focus is gone after an answer. A keyboard user gets
   * focus back in the composer; a tap does not, because focusing the input on
   * a phone opens its keyboard.
   */
  it("hands focus back after a keyboard answer and not after a tap", () => {
    const handlers = renderHint();
    // Enter or Space on a button fires a click whose detail is 0.
    fireEvent.click(screen.getByRole("button", { name: "Not now" }), { detail: 0 });
    expect(handlers.returnFocus).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Catch me up" }), { detail: 1 });
    expect(handlers.returnFocus).toHaveBeenCalledOnce();
  });

  it("carries no em or en dash", () => {
    renderHint();
    const text = screen.getByRole("status").textContent ?? "";
    expect(text).not.toContain("—");
    expect(text).not.toContain("–");
  });
});
