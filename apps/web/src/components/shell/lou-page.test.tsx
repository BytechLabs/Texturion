/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { AiFeatureUsage } from "@/lib/api/types";
import { LouPage } from "./lou-page";

const usage = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/api/usage", () => ({ useUsage: () => usage.current }));
const company = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => company }));

const t = makeTranslate("en");

afterEach(() => {
  cleanup();
  company.role = "owner";
});

function feature(key: string, over: Partial<AiFeatureUsage> = {}): AiFeatureUsage {
  return { key, label: key, used: 0, cap: 100, enabled: true, outcomes: [], outcomesRecorded: 0, ...over };
}

function show(...ai: AiFeatureUsage[]) {
  usage.current = { isPending: false, isLoadingError: false, data: { ai } };
  render(<LouPage />);
  return screen.getAllByRole("listitem");
}

describe("Lou overview", () => {
  it("says it is loading", () => {
    usage.current = { isPending: true, isLoadingError: false };
    render(<LouPage />);
    expect(screen.queryByRole("status", { name: t("shell.loading") })).not.toBeNull();
  });

  it("offers Try again when the usage did not load", () => {
    const refetch = vi.fn();
    usage.current = { isPending: false, isLoadingError: true, refetch };
    render(<LouPage />);
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("says what each skill does and names the button to press", () => {
    const [reply] = show(feature("suggest_reply"));
    expect(within(reply).getByRole("heading").textContent).toBe(t("shell.louReplyName"));
    expect(reply.textContent).toContain(t("thread.draftWithLou"));
    expect(reply.textContent).toContain(t("shell.louOn"));
    expect(reply.textContent).not.toContain("0");
  });

  it("shows what happened to the work once there is some", () => {
    const [reply] = show(
      feature("suggest_reply", {
        used: 12,
        outcomes: [
          { label: "sent as written", count: 9 },
          { label: "not used", count: 3 },
        ],
        outcomesRecorded: 12,
      }),
    );
    expect(reply.textContent).toContain(t("shell.louThisMonth", { count: "12" }));
    expect(reply.textContent).toContain("9 sent as written · 3 not used");
  });

  it("puts a skill that is off last, with a link to its switch", () => {
    const cards = show(feature("voicemail_intake", { enabled: false }), feature("call_wrapup"));
    expect(cards.map((card) => within(card).getByRole("heading").textContent)).toEqual([
      t("shell.louWrapupName"),
      t("shell.louIntakeName"),
    ]);
    expect(within(cards[1]).getByRole("link").getAttribute("href")).toBe("/settings/ai#ai-intake");
  });

  it("offers no switch to somebody who cannot change it", () => {
    company.role = "member";
    show(feature("voicemail_intake", { enabled: false }));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows the limit when it is close and says when it is used up", () => {
    const [near, spent] = show(
      feature("suggest_reply", { used: 80 }),
      feature("enrich", { used: 100 }),
    );
    expect(near.textContent).toContain(t("settings.aiUsageUsedOfCap", { used: "80", cap: "100" }));
    expect(near.textContent).toContain(t("settings.aiUsageNearCap"));
    expect(spent.textContent).toContain(t("shell.louLimitReached"));
  });

  it("still lists a skill this version has no words for", () => {
    const [card] = show(feature("something_new", { label: "something new" }));
    expect(card.textContent).toContain("something new");
  });
});
