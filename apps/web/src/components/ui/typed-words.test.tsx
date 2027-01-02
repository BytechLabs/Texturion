/** @vitest-environment happy-dom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "./dialog";

afterEach(cleanup);

function open() {
  const onOpenChange = vi.fn();
  render(
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>New task</DialogTitle>
        <input aria-label="Title" defaultValue="Boiler" />
        <input aria-label="Customer" role="combobox" aria-controls="customers" aria-expanded={false} />
      </DialogContent>
    </Dialog>,
  );
  const type = (name: string, value: string) => {
    const field = screen.getByLabelText(name);
    field.focus();
    fireEvent.change(field, { target: { value } });
  };
  // Radix starts watching, and answers a press, a moment later.
  const moment = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 5); }));
  const pressBeside = async () => {
    await moment();
    fireEvent.pointerDown(document.body, { button: 0, pointerType: "mouse" });
    fireEvent.click(document.body);
    await moment();
  };
  return { onOpenChange, type, pressBeside };
}

it("stays open when somebody presses beside words they typed", async () => {
  const { onOpenChange, type, pressBeside } = open();
  type("Title", "Boiler makes a noise");
  await pressBeside();
  expect(onOpenChange).not.toHaveBeenCalled();

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("closes on a press beside it when nothing was typed, or only looked for", async () => {
  const { onOpenChange, type, pressBeside } = open();
  type("Customer", "Ava");
  type("Title", "Boiler");
  await pressBeside();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
