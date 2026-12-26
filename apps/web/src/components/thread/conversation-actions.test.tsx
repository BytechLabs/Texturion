/**
 * @vitest-environment happy-dom
 */
/**
 * Every inbox row builds the conversation's action list on every render. The times
 * behind "Remind me later" are worked out only when that opens, one row at a time.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as shared from "@loonext/shared";

import { RecordContextMenu } from "@/components/ui/record-menu";
import { makeTranslate } from "@/i18n/translate";
import { submenuItems } from "@/lib/record-actions/types";

import { buildConversationActions } from "./conversation-actions";
import { formatPresetHint } from "./snooze-menu";

// Only the action definitions are under test, so no workspace is loaded.
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ userId: "u-1", role: "owner" }),
}));
vi.mock("@loonext/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof shared>();
  return {
    ...actual,
    laterPresets: vi.fn(actual.laterPresets),
  };
});

const t = makeTranslate("en");
const laterPresets = vi.mocked(shared.laterPresets);

function build(kind: shared.DeferralKind) {
  return buildConversationActions({
    t,
    state: {
      status: "open",
      isSpam: false,
      pinned: false,
      unread: false,
      muted: false,
      followed: false,
      hears: true,
      laterKind: kind,
      snoozedUntil: null,
      urgent: false,
      assignedUserId: null,
    },
    members: [],
    viewer: { canWrite: true, canDelete: false },
    blocked: false,
    unblocking: false,
    surface: { openHref: "/inbox/c-1", hasCatchUp: false },
    run: new Proxy({}, { get: () => () => {} }) as Parameters<
      typeof buildConversationActions
    >[0]["run"],
  });
}

beforeEach(() => {
  laterPresets.mockClear();
});
afterEach(cleanup);

describe("Remind me later", () => {
  it("is not worked out when a row builds its list or opens its menu", () => {
    const actions = build("snooze");
    render(
      <RecordContextMenu actions={actions}>
        <div data-testid="row">row</div>
      </RecordContextMenu>,
    );
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(screen.getByRole("menu")).toBeInstanceOf(Element);
    expect(laterPresets).not.toHaveBeenCalled();
  });

  it.each(["snooze", "follow_up"] as const)("offers the times of whose turn it is, each with its own: %s", (kind) => {
    const later = submenuItems(build(kind).find((action) => action.id === "later")!);
    expect(laterPresets).toHaveBeenCalledExactlyOnceWith(kind);
    const presets = laterPresets.mock.results[0].value as { id: string; at: number }[];
    expect(later.map((item) => item.id)).toEqual(["reply", ...presets.map((preset) => preset.id), "custom"]);
    expect(later.map((item) => item.trailing)).toEqual([
      undefined, ...presets.map((preset) => formatPresetHint(preset.at, t)), undefined,
    ]);
  });
});
