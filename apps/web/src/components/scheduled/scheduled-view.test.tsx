/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { ScheduledView } from "./scheduled-view";

const scheduled = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/api/scheduled-messages", async (original) => ({
  ...(await original<object>()),
  useScheduledMessages: () => scheduled.current,
  useCancelScheduledMessage: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/shell/phone-line", () => ({ usePhoneLine: () => ({ selected: null }) }));
vi.mock("@/components/shell/conversations-navigation", () => ({
  ConversationsNavigation: () => null,
}));

const t = makeTranslate("en");

afterEach(cleanup);

describe(ScheduledView, () => {
  it("offers Try again when the list did not load", () => {
    const refetch = vi.fn();
    scheduled.current = { isPending: false, isLoadingError: true, refetch };
    render(<ScheduledView />);
    expect(screen.queryByText(t("tasks.scheduledLoadFailed"))).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("says nothing is waiting once", () => {
    scheduled.current = { isPending: false, isLoadingError: false, data: [] };
    render(<ScheduledView />);
    expect(screen.getAllByText(/Nothing is waiting to send/)).toHaveLength(1);
  });
});
