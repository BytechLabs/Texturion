/**
 * @vitest-environment happy-dom
 */
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RowPlace } from "./use-flip-rows";
import { useFlipRows } from "./use-flip-rows";

const animate = vi.fn();

function Rows({ places }: { places: Record<string, RowPlace> }) {
  const elements = useRef(new Map<string, HTMLElement>());
  useFlipRows(elements, new Map(Object.entries(places)));
  return Object.keys(places).map((id) => (
    <div
      key={id}
      ref={(el) => {
        if (el) elements.current.set(id, Object.assign(el, { animate }));
      }}
    />
  ));
}

function move(from: Record<string, RowPlace>, to: Record<string, RowPlace>) {
  const { rerender } = render(<Rows places={from} />);
  rerender(<Rows places={to} />);
}

beforeEach(() => {
  animate.mockReset();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("inbox rows that move", () => {
  it("slide on top of the place the list gives them", () => {
    move({ a: { index: 0, start: 0 } }, { a: { index: 1, start: 113 } });

    expect(animate).toHaveBeenCalledExactlyOnceWith(
      [{ transform: "translateY(-113px)" }, { transform: "translateY(0px)" }],
      expect.objectContaining({ composite: "add" }),
    );
  });

  it("go straight to their place when only the heights above were corrected", () => {
    move(
      { a: { index: 0, start: 0 }, b: { index: 1, start: 84 } },
      { a: { index: 0, start: 0 }, b: { index: 1, start: 113 } },
    );

    expect(animate).not.toHaveBeenCalled();
  });

  it("don't slide for somebody who asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));

    move({ a: { index: 0, start: 0 } }, { a: { index: 1, start: 113 } });

    expect(animate).not.toHaveBeenCalled();
  });
});
