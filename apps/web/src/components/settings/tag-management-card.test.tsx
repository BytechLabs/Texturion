/**
 * @vitest-environment happy-dom
 *
 * #298 — the tag list, and the sentence an admin reads before an irreversible
 * merge.
 *
 * What is tested here is what this card could lie about. The counts are the
 * whole reason it exists ("cleanup is impossible without being able to see the
 * problem"), and the merge confirmation is the only thing between an admin and
 * an operation that cannot be undone by retyping a name — so those two get the
 * assertions, with the way in to them: pressing the row.
 */
import { cleanup, fireEvent, render as mount, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TagManagementCard } from "./tag-management-card";

type Row = {
  tag_id: string;
  name: string;
  uses: number;
  description?: string | null;
  last_used?: string | null;
};

const state: { rows: Row[]; locked: boolean } = { rows: [], locked: false };
const { updateTag } = vi.hoisted(() => ({ updateTag: vi.fn() }));

vi.mock("@/lib/api/tags", () => ({
  useTagUsage: () => ({ data: { data: state.rows }, isPending: false }),
  useMergeTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTag: () => ({ mutate: updateTag, isPending: false }),
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: { id: "co-1", tags_locked: state.locked } }),
  useUpdateCompany: () => ({ mutate: vi.fn(), isPending: false }),
}));

afterEach(() => {
  cleanup();
  updateTag.mockReset();
});

function render(
  next: Partial<typeof state> & { canManage?: boolean } = {},
): string {
  Object.assign(state, {
    rows: [
      {
        tag_id: "t1",
        name: "Warranty",
        uses: 12,
        description: "Work we are going back to fix for free.",
        last_used: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      { tag_id: "t2", name: "Wrnty", uses: 1, description: null, last_used: null },
      { tag_id: "t3", name: "Roof", uses: 0, description: null, last_used: null },
    ],
    locked: false,
    ...next,
  });
  return renderToStaticMarkup(
    <TagManagementCard canManage={next.canManage ?? true} />,
  )
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x2F;", "/");
}

describe("#298 the usage list", () => {
  it("counts in conversations, so the near-duplicate is visible next to the real one", () => {
    // The names alone say nothing — every one of them looked reasonable to
    // whoever made it. "Warranty 12" beside "Wrnty 1" is the entire insight.
    const html = render();
    expect(html).toContain("12 conversations");
    expect(html).toContain("1 conversation");
    expect(html).not.toContain("1 conversations");
  });

  it("calls a zero 'never used' rather than '0 conversations'", () => {
    // "0 conversations" reads as a value still loading. "never used" reads as the
    // verdict it is, which is what makes the tail of the list actionable.
    expect(render()).toContain("never used");
    expect(render()).not.toContain("0 conversations");
  });

  it("renders nothing at all when the workspace has no tags", () => {
    // A card headed "Tags" over an empty list teaches an admin that tags are
    // broken, not that they have not started.
    expect(render({ rows: [] })).toBe("");
  });

  it("is plain rows, with nothing to press, for somebody who cannot curate", () => {
    const html = render({ canManage: false });
    expect(html).toContain("Warranty");
    expect(html).not.toContain("<button");
  });

  it("shows what a tag MEANS, and when it was last used", () => {
    // The two things the names alone cannot say. A tag with forty uses and
    // nothing since March is a category the crew has quietly stopped
    // believing in, and the count on its own reads as healthy.
    const html = render();
    expect(html).toContain("Work we are going back to fix for free.");
    expect(html).toContain("last ");
  });

  it("says what a tag means from its row, and repeats no button down the list", () => {
    render();
    mount(<TagManagementCard canManage />);
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Warranty/ }));
    fireEvent.change(screen.getByLabelText("What does this one mean?"), {
      target: { value: "Free return visits" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateTag.mock.calls[0][0]).toEqual({
      tagId: "t1",
      patch: { description: "Free return visits" },
    });
  });

  it("closes the tag before it asks which tag to keep", () => {
    render();
    mount(<TagManagementCard canManage />);
    fireEvent.click(screen.getByRole("button", { name: /^Wrnty/ }));
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(screen.getByText("Merge “Wrnty” into another tag")).toBeInstanceOf(Element);
    expect(screen.queryByLabelText("What does this one mean?")).toBeNull();
  });

  it("offers no merge when there is nothing to merge INTO", () => {
    render({ rows: [{ tag_id: "t1", name: "Warranty", uses: 3 }] });
    mount(<TagManagementCard canManage />);
    fireEvent.click(screen.getByRole("button", { name: /^Warranty/ }));
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
  });
});

describe("#298 the creation lock", () => {
  it("is one switch in the tag list, which says the crew keeps using what exists", () => {
    render();
    mount(<TagManagementCard canManage />);
    const lock = screen.getByRole("switch", { name: "Only owners and admins can create tags" });
    expect(lock.closest("section")?.id).toBe("tags");
    expect(screen.getByText("Everyone can still use the tags you have.")).toBeInstanceOf(Element);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });

  it("is not shown to somebody who could not act on it", () => {
    expect(render({ canManage: false })).not.toContain(
      "Only owners and admins can create tags",
    );
  });
});
