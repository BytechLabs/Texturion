/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createdToast } from "./created-toast";
import { Toaster } from "./sonner";

afterEach(cleanup);

it("stays while it is pressed itself, and goes once somebody presses anything else", async () => {
  const onOpen = vi.fn();
  render(<><button type="button">Add a name</button><Toaster /></>);
  act(() => void createdToast({ message: "Task created.", openLabel: "Open", onOpen }));
  const open = await screen.findByRole("button", { name: "Open" });
  fireEvent.pointerDown(open);
  expect(open.closest<HTMLElement>("[data-sonner-toast]")?.dataset.removed).toBe("false");
  fireEvent.pointerDown(screen.getByRole("button", { name: "Add a name" }));
  await waitFor(() => expect(screen.queryByText("Task created.")).toBeNull());
  expect(onOpen).not.toHaveBeenCalled();
});
