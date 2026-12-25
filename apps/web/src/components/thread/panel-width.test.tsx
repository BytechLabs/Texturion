/**
 * @vitest-environment happy-dom
 */
/**
 * #742, D241: the grip pill drags. Dragging from the pill or the border resizes
 * the panel live and saves on release; without a drag, a press goes to the next
 * of three widths and the arrow keys step.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_WIDTH,
  PANEL_MIN_WIDTH,
  PANEL_WIDTH_KEY,
  PanelResizeHandle,
  usePanelWidth,
} from "./panel-width";

function Harness() {
  const { width, widthRef, resize, commit } = usePanelWidth();
  return (
    <div>
      <output data-testid="width">{width}</output>
      <PanelResizeHandle
        width={width}
        widthRef={widthRef}
        onResize={resize}
        onCommit={commit}
      />
    </div>
  );
}

const shown = () => Number(screen.getByTestId("width").textContent);
const saved = () => window.localStorage.getItem(PANEL_WIDTH_KEY);
const move = (clientX: number) =>
  act(() => {
    window.dispatchEvent(new MouseEvent("pointermove", { clientX }));
  });
const release = () =>
  act(() => {
    window.dispatchEvent(new MouseEvent("pointerup"));
  });

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("#742 panel width", () => {
  it("dragging from the grip pill widens live and saves only on release", () => {
    render(<Harness />);
    const pill = screen.getByTestId("panel-grip");
    fireEvent.pointerDown(pill, { clientX: 500 });
    move(450); // left is wider
    expect(shown()).toBe(PANEL_DEFAULT_WIDTH + 50);
    expect(saved()).toBeNull();
    move(480);
    expect(shown()).toBe(PANEL_DEFAULT_WIDTH + 20);
    release();
    expect(saved()).toBe(String(PANEL_DEFAULT_WIDTH + 20));
  });

  it("the pill opens nothing", () => {
    render(<Harness />);
    const pill = screen.getByTestId("panel-grip");
    expect(pill.closest("button")).toBeNull();
    fireEvent.pointerDown(pill, { clientX: 500 });
    release();
    fireEvent.click(pill);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a drag clamps to the limits", () => {
    render(<Harness />);
    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 500 });
    move(-2000);
    expect(shown()).toBe(PANEL_MAX_WIDTH);
    move(3000);
    expect(shown()).toBe(PANEL_MIN_WIDTH);
    release();
  });

  it("arrow keys nudge by 16, Shift by 64, and save", () => {
    render(<Harness />);
    const bar = screen.getByRole("separator");
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(shown()).toBe(PANEL_DEFAULT_WIDTH + 16);
    fireEvent.keyDown(bar, { key: "ArrowRight", shiftKey: true });
    // 316 - 64 = 252, clamped up to the minimum.
    expect(shown()).toBe(PANEL_MIN_WIDTH);
    expect(saved()).toBe(String(shown()));
    fireEvent.keyDown(bar, { key: "End" });
    expect(shown()).toBe(PANEL_MAX_WIDTH);
  });

  it("a press without a drag goes to the next width, and round again", () => {
    render(<Harness />);
    const press = () => {
      fireEvent.pointerDown(screen.getByTestId("panel-grip"), { clientX: 500 });
      move(501);
      release();
    };
    press();
    expect(shown()).toBe(440);
    expect(saved()).toBe("440");
    press();
    expect(shown()).toBe(PANEL_MIN_WIDTH);
    press();
    expect(shown()).toBe(PANEL_DEFAULT_WIDTH);
  });

  it("a saved width is the first width drawn, with no flip from the default", () => {
    window.localStorage.setItem(PANEL_WIDTH_KEY, "420");
    const drawn: number[] = [];
    function Recorder() {
      drawn.push(usePanelWidth().width);
      return null;
    }
    render(<Recorder />);
    expect(drawn).toEqual([420]);
  });
});
