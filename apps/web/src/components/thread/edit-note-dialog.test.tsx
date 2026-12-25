/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditNoteDialog } from "./edit-note-dialog";

const mutate = vi.hoisted(() => vi.fn<(input: unknown, handlers: { onSuccess: () => void }) => void>());
vi.mock("@/lib/api/messages", () => ({ useEditNote: () => ({ mutate, isPending: false }) }));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

function open(note: Partial<{ body: string; hasFiles: boolean }> = {}) {
  const onClose = vi.fn<() => void>();
  render(<EditNoteDialog note={{ id: "n1", body: "Gate code 1234", hasFiles: false, ...note }} onClose={onClose} />);
  return { onClose, words: screen.getByRole("textbox"), save: screen.getByRole("button", { name: "Save" }) };
}

describe("editing a note", () => {
  it("saves the new words and closes", () => {
    const { onClose, words, save } = open();
    fireEvent.change(words, { target: { value: " Gate code 4321 " } });
    fireEvent.click(save);
    expect(mutate.mock.calls[0][0]).toEqual({ id: "n1", body: "Gate code 4321" });
    mutate.mock.calls[0][1].onSuccess();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("sends nothing when nothing changed", () => {
    const { onClose, save } = open();
    fireEvent.click(save);
    expect(mutate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("can be emptied only when a file is left", () => {
    const { words, save } = open();
    fireEvent.change(words, { target: { value: " " } });
    expect(save.hasAttribute("disabled")).toBe(true);
    cleanup();
    const withFile = open({ hasFiles: true });
    fireEvent.change(withFile.words, { target: { value: "" } });
    expect(withFile.save.hasAttribute("disabled")).toBe(false);
  });
});
