/** @vitest-environment happy-dom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { undoableToast } from "./optimistic-undo";
import { Sheet, SheetContent, SheetTitle } from "./sheet-base";
import { Toaster } from "./sonner";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await act(async () => {
    toast.dismiss();
    await vi.runOnlyPendingTimersAsync();
  });
  cleanup();
  vi.useRealTimers();
});

async function undoOver(open: (onOpenChange: (next: boolean) => void) => ReactNode) {
  const onOpenChange = vi.fn();
  const onUndo = vi.fn();
  render(<>{open(onOpenChange)}<Toaster /></>);
  await act(async () => {
    undoableToast({ message: "It comes back by itself.", undoLabel: "Undo", onUndo });
    await vi.advanceTimersByTimeAsync(50);
  });
  const undo = screen.getByText("Undo");
  return { undo, onUndo, onOpenChange };
}

const panel = (onOpenChange: (next: boolean) => void) => (
  <Sheet open onOpenChange={onOpenChange}>
    <SheetContent closeLabel="Close"><SheetTitle>Service the furnace</SheetTitle></SheetContent>
  </Sheet>
);

const dialog = (onOpenChange: (next: boolean) => void) => (
  <Dialog open onOpenChange={onOpenChange}>
    <DialogContent><DialogTitle>Book a time</DialogTitle></DialogContent>
  </Dialog>
);

it.each([["a panel", panel], ["a dialog", dialog]])("undoes over %s and leaves it open", async (_, open) => {
  const { undo, onUndo, onOpenChange } = await undoOver(open);

  expect(undo.closest("[data-sonner-toast]")?.className).toContain("pointer-events-auto");
  fireEvent.pointerDown(undo, { button: 0, pointerType: "mouse" });
  fireEvent.click(undo);

  expect(onUndo).toHaveBeenCalledOnce();
  expect(onOpenChange).not.toHaveBeenCalled();
});

it.each([["a panel", panel], ["a dialog", dialog]])("lets the keyboard go to a notice over %s, and Escape comes back", async (_, open) => {
  const { undo, onOpenChange } = await undoOver(open);
  const inside = document.activeElement;
  expect(screen.getByRole("dialog").contains(inside)).toBe(true);

  act(() => { undo.focus(); });
  expect(document.activeElement).toBe(undo);

  fireEvent.keyDown(undo, { key: "Escape", code: "Escape" });
  expect(document.activeElement).toBe(inside);
  expect(onOpenChange).not.toHaveBeenCalled();
});
