/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StagedFileChips } from "./staged-file-chips";

afterEach(cleanup);

it("shows a photo, and its name when this browser can't show it", () => {
  const files = [{ id: "photo", file: new File(["x"], "IMG_2041.heic", { type: "image/heic" }) }];
  const { container } = render(<StagedFileChips files={files} onRemove={vi.fn()} onMarkUp={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Draw on IMG_2041.heic" })).toBeInstanceOf(Element);
  expect(screen.queryByText("IMG_2041.heic")).toBeNull();

  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("IMG_2041.heic")).toBeInstanceOf(Element);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByRole("button", { name: "Remove IMG_2041.heic" })).toBeInstanceOf(Element);
});

it("shows a video, and its name when this browser can't show it", () => {
  const files = [{ id: "video", file: new File(["x"], "pump.mov", { type: "video/quicktime" }) }];
  const { container } = render(<StagedFileChips files={files} onRemove={vi.fn()} onMarkUp={vi.fn()} />);
  expect(screen.getByRole("img", { name: "pump.mov" })).toBeInstanceOf(Element);
  expect(screen.queryByRole("button", { name: /Draw on/ })).toBeNull();

  fireEvent.error(container.querySelector("video")!);
  expect(screen.getByText("pump.mov")).toBeInstanceOf(Element);
  expect(container.querySelector("video")).toBeNull();
});
