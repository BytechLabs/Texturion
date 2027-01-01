// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type * as Scheduled from "@/lib/api/scheduled-messages";
import { ScheduledStrip } from "./scheduled-strip";

const world = vi.hoisted(() => ({
  update: vi.fn(),
  cancel: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/lib/api/scheduled-messages", async (original) => ({
  ...(await original<typeof Scheduled>()),
  useUpdateScheduledMessage: () => ({ mutateAsync: world.update, isPending: false }),
  useCancelScheduledMessage: () => ({ mutate: world.cancel, isPending: false }),
  useSendOfferedTexts: () => ({ mutate: world.send, isPending: false }),
}));

const waiting = (id: string, extra: Partial<Scheduled.ScheduledMessage> = {}) => ({
  id,
  body: `Text ${id}`,
  send_at: "2099-01-05T16:00:00Z",
  clock_timezone: "America/Toronto",
  status: "pending",
  held_reason: null,
  held_reason_key: null,
  allowed_actions: ["edit", "cancel"],
  ...extra,
});

const show = (...rows: unknown[]) => {
  render(<ScheduledStrip rows={rows as Scheduled.ScheduledMessage[]} clock={null} />);
};
// The line under a text belongs to the button, so its name starts with the text.
const open = (text: string) => fireEvent.keyDown(screen.getByRole("button", { name: (name) => name.startsWith(text) }), { key: "Enter" });

beforeEach(() => {
  world.update.mockReset().mockResolvedValue({});
  world.cancel.mockReset();
});
afterEach(cleanup);

it("says when a waiting text goes out, and changes nothing until it is pressed", () => {
  show(waiting("a"));
  expect(screen.getByText(/^Goes out /).textContent).toContain("their time");
  expect(screen.getAllByRole("button")).toHaveLength(1);

  open("Text a");
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
    "Send now", "Edit text", "Change time", "Don't send",
  ]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Don't send" }));
  expect(world.cancel).toHaveBeenCalledWith("a");
});

it("sends a held one right away, once the late hour there is confirmed", async () => {
  world.update.mockRejectedValueOnce(
    new ApiError("quiet_hours_confirmation_required", "That lands at 22:00 where this customer is.", 409),
  );
  show(waiting("a", { status: "held", held_reason: "They replied." }));
  expect(screen.queryByText(/^Goes out /)).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
  const dialog = await screen.findByRole("dialog");
  expect(world.update).toHaveBeenLastCalledWith({ id: "a", send_now: true });
  fireEvent.click([...dialog.querySelectorAll("button")].find((button) => button.textContent === "Send now") as HTMLElement);
  expect(world.update).toHaveBeenLastCalledWith({ id: "a", send_now: true, quiet_hours_confirmed: true });
});

it("can't send a text to somebody who opted out, only put it away once they know", () => {
  show(waiting("a", { status: "held", needs_yes: true, held_reason_key: "domain.scheduledHoldNeedsYesOptedOut", allowed_actions: ["cancel"] }));
  expect(screen.queryByText("Not sent")).not.toBeNull();
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Mark as told"]);
});

it("folds a long queue to the next one and any that is stuck", () => {
  show(waiting("a"), waiting("b"), waiting("c", { status: "held" }), waiting("d"));
  expect(screen.queryByText("Text b")).toBeNull();
  expect(screen.queryByText("Text c")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all 4" }));
  expect(screen.getAllByText(/^Text /)).toHaveLength(4);
  expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
});

it("only shows the text to somebody who may not change it", () => {
  show(waiting("a", { allowed_actions: [] }));
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText("Text a")).not.toBeNull();
});

it("sends one nobody has said yes to without calling it a problem", () => {
  show(waiting("a", { status: "held", needs_yes: true, held_reason: "Nobody has sent this yet.", held_reason_key: "domain.scheduledHoldNeedsYes" }));
  expect(screen.getByText(/^Nobody has sent this yet\./).parentElement?.className).not.toContain("amber");
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(world.send).toHaveBeenCalledWith({ texts: [{ id: "a" }], drop: [] }, expect.anything());
  expect(world.update).not.toHaveBeenCalled();
});
