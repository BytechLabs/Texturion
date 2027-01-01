/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { FieldText } from "./field-row";

afterEach(cleanup);

it("keeps the words being typed when a colleague saves, and says what they were written over", () => {
  const onCommit = vi.fn<(text: string, was: string) => void>();
  const field = (value: string) => <FieldText aria-label="Details" multiline value={value} onCommit={onCommit} />;
  const { rerender } = render(field("Bring the ladder"));
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "Bring the ladder\nRing first" } });
  rerender(field("Bring the ladder\nPark at the back"));
  expect(box).toHaveProperty("value", "Bring the ladder\nRing first");
  fireEvent.blur(box);
  expect(onCommit).toHaveBeenCalledExactlyOnceWith("Bring the ladder\nRing first", "Bring the ladder");
});

it("shows a colleague's words when nothing is being typed", () => {
  const { rerender } = render(<FieldText aria-label="Details" value="Bring the ladder" onCommit={vi.fn()} />);
  rerender(<FieldText aria-label="Details" value="Park at the back" onCommit={vi.fn()} />);
  expect(screen.getByRole("textbox")).toHaveProperty("value", "Park at the back");
});

it("goes over the stored words again when the last save didn't go through", () => {
  const onCommit = vi.fn<(text: string, was: string) => void>();
  const field = (value: string) => <FieldText aria-label="Details" multiline value={value} onCommit={onCommit} />;
  const { rerender } = render(field("Ladder"));
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "Ladder\nTorch" } });
  fireEvent.blur(box);
  rerender(field("Ladder\nTorch"));
  fireEvent.change(box, { target: { value: "Ladder\nTorch\nTape" } });
  rerender(field("Ladder"));
  fireEvent.blur(box);
  expect(onCommit).toHaveBeenLastCalledWith("Ladder\nTorch\nTape", "Ladder");
});
