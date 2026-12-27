// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PointerFocus } from "./pointer-focus";

afterEach(cleanup);

const isPointer = () => document.documentElement.dataset.pointer !== undefined;

describe(PointerFocus, () => {
  it("knows a mouse or a finger from a keyboard", () => {
    render(<PointerFocus />);
    expect(isPointer()).toBe(false);
    fireEvent.pointerDown(document.body);
    expect(isPointer()).toBe(true);
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(isPointer()).toBe(false);
  });

  it("leaves nothing behind", () => {
    const { unmount } = render(<PointerFocus />);
    fireEvent.pointerDown(document.body);
    unmount();
    expect(isPointer()).toBe(false);
  });
});
