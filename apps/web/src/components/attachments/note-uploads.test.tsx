// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { dropAllNoteUploads, isNoteShown, noteUploads, uploadToNote } from "@/lib/attachments/note-uploads";

import { NoteUploads } from "./note-uploads";

/** What becomes of a note's files once the note itself is saved (D28, D343). */

const video = new File(["x"], "pump.mp4", { type: "video/mp4" });
const pdf = new File(["x"], "quote.pdf", { type: "application/pdf" });

const show = (noteId = "n1") =>
  render(<LocaleProvider userLocale="en"><NoteUploads noteId={noteId} /></LocaleProvider>);

/** An upload that waits until the test answers it. */
function server() {
  const asked: { file: File; answer: () => void; refuse: (why: unknown) => void }[] = [];
  const uploadOne = vi.fn((file: File) => new Promise<void>((resolve, reject) => {
    asked.push({ file, answer: resolve, refuse: reject });
  }));
  return { asked, uploadOne };
}
const settle = (answer: () => void) => act(async () => { answer(); await Promise.resolve(); });
const leaving = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

afterEach(() => {
  cleanup();
  dropAllNoteUploads();
});

describe("the files of a note on their way", () => {
  it("stand in the note one after another, until each is on the server", async () => {
    const { asked, uploadOne } = server();
    show();
    let done: Promise<number> = Promise.resolve(-1);
    act(() => { done = uploadToNote("n1", [video, pdf], uploadOne); });
    expect(screen.getByRole("status").textContent).toBe("Uploading…");
    expect(screen.getByRole("img", { name: "pump.mp4" }).isConnected).toBe(true);
    expect(screen.queryByRole("button")).toBeNull();
    expect(asked.map(({ file }) => file.name)).toEqual(["pump.mp4"]);
    expect(leaving()).toBe(true);

    await settle(asked[0].answer);
    expect(screen.queryByRole("img", { name: "pump.mp4" })).toBeNull();
    expect(asked.map(({ file }) => file.name)).toEqual(["pump.mp4", "quote.pdf"]);
    await settle(asked[1].answer);
    await expect(done).resolves.toBe(0);
    expect(screen.queryByRole("status")).toBeNull();
    expect(leaving()).toBe(false);
  });

  it("stay when they didn't get there, and go again with one press", async () => {
    const { asked, uploadOne } = server();
    show();
    act(() => { void uploadToNote("n1", [video, pdf], uploadOne); });
    await settle(() => asked[0].refuse(new TypeError("Failed to fetch")));
    await settle(asked[1].answer);
    expect(screen.getByRole("alert").textContent).toBe("Didn't upload");
    expect(screen.queryByText("quote.pdf")).toBeNull();
    expect(leaving()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("status").isConnected).toBe(true);
    expect(asked[2].file).toBe(video);
    await settle(asked[2].answer);
    expect(noteUploads("n1")).toEqual([]);
  });

  it("say why the server refused one, which can only be taken out", async () => {
    const { asked, uploadOne } = server();
    show();
    act(() => { void uploadToNote("n1", [pdf], uploadOne); });
    await settle(() => asked[0].refuse(new ApiError("validation_failed", "That file type isn't allowed.", 422)));
    expect(screen.getByRole("alert").textContent).toBe("That file type isn't allowed.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove quote.pdf" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("belong to one note, and go when somebody signs out", async () => {
    const { asked, uploadOne } = server();
    show("n2");
    act(() => { void uploadToNote("n1", [video, pdf], uploadOne); });
    expect(screen.queryByRole("status")).toBeNull();
    expect([isNoteShown("n1"), isNoteShown("n2")]).toEqual([false, true]);
    act(() => dropAllNoteUploads());
    await settle(asked[0].answer);
    expect(uploadOne).toHaveBeenCalledOnce();
    expect(noteUploads("n1")).toEqual([]);
  });
});
