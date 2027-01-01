/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskDetail } from "@/lib/api/types";
import { TaskSource } from "./task-source";

vi.mock("@/lib/use-is-xl", () => ({ useHasPanelBeside: () => true }));

afterEach(cleanup);

function open(title: string, body: string, conversation: string | null = "v1") {
  const task = {
    id: "t1",
    title,
    conversation_id: conversation,
    message_id: "m1",
    source_message: { id: "m1", body, direction: "inbound" },
    source_call: null,
  } as unknown as TaskDetail;
  render(<TaskSource task={task} />);
}

describe("where a task came from", () => {
  it("shows the customer's words when they say more than the name", () => {
    open("The tap drips", "Hi, the tap drips. It is the one upstairs.");
    expect(screen.getByText("Hi, the tap drips. It is the one upstairs.")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "From a text" })).toBeInstanceOf(Element);
  });

  it("keeps only the way to the text when the name already says it", () => {
    open("No hot water", "No hot water");
    expect(screen.queryByText("No hot water")).toBeNull();
    expect(screen.getByRole("link", { name: "From a text" })).toBeInstanceOf(Element);
  });

  it("shows the words when nothing leads to the text", () => {
    open("No hot water", "No hot water", null);
    expect(screen.getByText("No hot water")).toBeInstanceOf(Element);
  });
});
