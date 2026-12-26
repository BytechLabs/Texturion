/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ExportsApi from "@/lib/api/exports";
import type { DataExport } from "@/lib/api/types";

import { ExportDataCard } from "./export-data-card";

const { newest, start } = vi.hoisted(() => ({
  newest: { current: undefined as DataExport | undefined },
  start: vi.fn(),
}));

vi.mock("@/lib/api/exports", async (original) => ({
  ...(await original<typeof ExportsApi>()),
  useDataExports: () => ({ isPending: false, data: { data: newest.current ? [newest.current] : [] } }),
  useRequestDataExport: () => ({ isPending: false, mutate: start }),
}));

function row(overrides: Partial<DataExport>): DataExport {
  return {
    id: "e1",
    kind: "workspace",
    status: "ready",
    row_counts: {},
    error: null,
    requested_at: "2026-12-03T16:00:00Z",
    completed_at: "2026-12-03T16:00:09Z",
    expires_at: "2026-12-10T16:00:09Z",
    files: [],
    ...overrides,
  };
}

const zip = (number: number, bytes: number) => ({
  name: `Harbour Painting (${number}).zip`,
  url: `https://files.test/${number}`,
  size_bytes: bytes,
});

beforeEach(() => {
  newest.current = undefined;
  start.mockReset();
});

afterEach(cleanup);

describe("the export card", () => {
  it("starts an export in one click", () => {
    render(<ExportDataCard />);
    fireEvent.click(screen.getByRole("button", { name: "Export my data" }));
    expect(start).toHaveBeenCalledOnce();
  });

  it("offers nothing to press while it is being made", () => {
    newest.current = row({ status: "running" });
    render(<ExportDataCard />);
    expect(screen.getByRole("status").textContent).toContain("We'll email you");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("downloads the finished zip, with its size and when it goes away", () => {
    newest.current = row({ files: [zip(1, 48_000_000)] });
    render(<ExportDataCard />);
    expect(screen.getByRole("link", { name: "Download (46 MB)" }).getAttribute("href"))
      .toBe("https://files.test/1");
    screen.getByText("Made on Dec 3, 2026. We delete it on Dec 10, 2026.");
    expect(screen.queryByText("Make a new one")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Make a new one" }));
    expect(start).toHaveBeenCalledOnce();
  });

  it("leaves the size out when it is mostly spreadsheets", () => {
    newest.current = row({ files: [zip(1, 0)] });
    render(<ExportDataCard />);
    expect(screen.getByRole("link").textContent).toBe("Download");
  });

  it("opens the parts of a workspace too big for one zip from the one button", () => {
    newest.current = row({ files: [zip(1, 1_200_000_000), zip(2, 700_000_000)] });
    render(<ExportDataCard />);
    expect(screen.queryByText(/Download 1/)).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Download" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((part) => part.textContent))
      .toEqual(["Download 1 of 2 (1.1 GB)", "Download 2 of 2 (668 MB)"]);
  });

  it("says when the last one failed, and lets them try again", () => {
    newest.current = row({ status: "failed" });
    render(<ExportDataCard />);
    screen.getByText("The last export didn't finish. Try again.");
    expect(screen.getByRole("button").textContent).toBe("Export my data");
  });
});
