import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";

/** Presses the line of every shut settings card, so its content shows. */
export function openCards(): void {
  for (const line of screen.queryAllByRole("button", { expanded: false })) fireEvent.click(line);
}

export function renderOpen(ui: ReactElement) {
  const view = render(ui);
  openCards();
  return view;
}
