// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskCommentComposer } from "./task-composer";

const add = vi.fn();
const upload = vi.fn();

vi.mock(import("@/lib/api/task-activity"), async (original) => ({
  ...(await original()),
  useAddTaskComment: () => ({ mutateAsync: add }) as never,
  useUploadCommentFiles: () => ({ mutateAsync: upload }) as never,
}));
vi.mock(import("./reference-picker"), () => ({ ReferencePicker: () => null }) as never);

beforeEach(() => {
  add.mockResolvedValue({ id: "k1" });
  upload.mockResolvedValue({ uploaded: 1, failed: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the comment box", () => {
  it("posts a photo with nothing written", async () => {
    const onPosted = vi.fn();
    const { container } = render(<TaskCommentComposer taskId="t1" onPosted={onPosted} />);
    const post = screen.getByRole<HTMLButtonElement>("button", { name: "Post" });
    expect(post.disabled).toBe(true);

    const photo = new File(["x"], "leak.jpg", { type: "image/jpeg" });
    const picker = container.querySelector<HTMLInputElement>("input[type=file]");
    if (!picker) throw new Error("no file picker");
    fireEvent.change(picker, { target: { files: [photo] } });
    await waitFor(() => expect(post.disabled).toBe(false));
    fireEvent.click(post);

    await waitFor(() => expect(upload).toHaveBeenCalledWith({ commentId: "k1", files: [photo] }));
    expect(add).toHaveBeenCalledWith({ body: "" });
    expect(onPosted).toHaveBeenCalledWith("k1");
  });

  it("keeps a photo that didn't upload, and adds it to the same note", async () => {
    const photo = new File(["x"], "leak.jpg", { type: "image/jpeg" });
    upload.mockResolvedValueOnce({ uploaded: 0, failed: [{ file: photo, name: "leak.jpg", message: "Offline" }] });
    const { container } = render(<TaskCommentComposer taskId="t1" onPosted={vi.fn()} />);
    const picker = container.querySelector<HTMLInputElement>("input[type=file]");
    if (!picker) throw new Error("no file picker");
    const post = screen.getByRole<HTMLButtonElement>("button", { name: "Post" });
    fireEvent.change(picker, { target: { files: [photo] } });
    await waitFor(() => expect(post.disabled).toBe(false));
    fireEvent.click(post);

    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    await waitFor(() => expect(post.disabled).toBe(false));
    expect(screen.getByAltText("leak.jpg")).not.toBeNull();
    fireEvent.click(post);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenLastCalledWith({ commentId: "k1", files: [photo] });
    expect(add).toHaveBeenCalledOnce();
  });
});
