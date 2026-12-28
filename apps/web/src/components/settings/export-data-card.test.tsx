/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ExportsApi from "@/lib/api/exports";
import type { DataExport } from "@/lib/api/types";

import { ExportDataCard } from "./export-data-card";

const { newest, start, links } = vi.hoisted(() => ({
  newest: { current: undefined as DataExport | undefined },
  start: vi.fn(),
  links: vi.fn(),
}));

vi.mock("@/lib/api/exports", async (original) => ({
  ...(await original<typeof ExportsApi>()),
  useDataExports: () => ({ isPending: false, data: { data: newest.current ? [newest.current] : [] } }),
  useRequestDataExport: () => ({ isPending: false, mutate: start }),
  useExportLinks: () => ({ isPending: false, mutate: links }),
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
  links.mockReset();
});

afterEach(cleanup);

function open() {
  fireEvent.click(screen.getByRole("button", { name: /^Export your data/ }));
}

describe("the export row", () => {
  it("is one row, and says what is in the file before it starts", () => {
    const { container } = render(<ExportDataCard />);
    expect(container.textContent).toBe("Export your data");
    open();
    expect(screen.getByText(/One zip file with your customers/)).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: "Start the export" }));
    expect(start).toHaveBeenCalledOnce();
  });

  it("offers nothing to press while it is being made", () => {
    newest.current = row({ status: "running" });
    render(<ExportDataCard />);
    expect(screen.getByRole("status").textContent).toContain("We'll email you");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/One zip file/)).toBeNull();
  });

  it("says when the finished one goes away, and downloads it with its size", () => {
    newest.current = row({ files: [zip(1, 48_000_000)] });
    render(<ExportDataCard />);
    screen.getByText("Made on Dec 3, 2026. We delete it on Dec 10, 2026.");
    open();
    const goTo = vi.spyOn(window.location, "assign").mockReturnValue();
    fireEvent.click(screen.getByRole("button", { name: "Download (46 MB)" }));
    expect(links).toHaveBeenCalledExactlyOnceWith("e1", expect.anything());
    links.mock.calls[0]?.[1].onSuccess(row({ files: [{ ...zip(1, 0), url: "https://files.test/fresh" }] }));
    expect(goTo).toHaveBeenCalledExactlyOnceWith("https://files.test/fresh");
    expect(screen.queryByText(/One zip file/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make a new export" }));
    expect(start).toHaveBeenCalledOnce();
  });

  it("leaves the size out when it is mostly spreadsheets", () => {
    newest.current = row({ files: [zip(1, 0)] });
    render(<ExportDataCard />);
    open();
    expect(screen.getByRole("button", { name: "Download" })).toBeInstanceOf(Element);
  });

  it("lists the parts of a workspace too big for one zip", () => {
    newest.current = row({ files: [zip(1, 1_200_000_000), zip(2, 700_000_000)] });
    render(<ExportDataCard />);
    open();
    expect(screen.getAllByRole("button", { name: /^Download/ }).map((part) => part.textContent))
      .toEqual(["Download 1 of 2 (1.1 GB)", "Download 2 of 2 (668 MB)"]);
    const goTo = vi.spyOn(window.location, "assign").mockReturnValue();
    fireEvent.click(screen.getByRole("button", { name: /^Download 2 of 2/ }));
    links.mock.calls[0]?.[1].onSuccess(newest.current);
    expect(goTo).toHaveBeenCalledExactlyOnceWith("https://files.test/2");
  });

  it("says when the last one failed, and lets them try again", () => {
    newest.current = row({ status: "failed" });
    render(<ExportDataCard />);
    expect(screen.getByText("The last export didn't finish. Try again.")).toBeInstanceOf(Element);
    open();
    expect(screen.getByRole("button", { name: "Start the export" })).toBeInstanceOf(Element);
  });

  it("is a plain row again once the file has been deleted", () => {
    newest.current = row({ status: "expired" as DataExport["status"] });
    const { container } = render(<ExportDataCard />);
    expect(container.textContent).toBe("Export your data");
  });
});
