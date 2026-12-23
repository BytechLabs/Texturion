/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamNotificationsCard } from "./team-notifications-card";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    data: { lead_chase_crew_enabled: false, push_include_content: true },
  }),
  useUpdateCompany: () => ({ mutate, isPending: false }),
}));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

describe(TeamNotificationsCard, () => {
  it("says who these settings are for", () => {
    render(<TeamNotificationsCard />);
    expect(screen.getByRole("heading", { name: "For everyone on your team" })).toBeDefined();
  });

  it("names the wait, and that it only runs in business hours", () => {
    render(<TeamNotificationsCard />);
    expect(screen.getByRole("switch", { name: "Tell the whole crew after 5 minutes" })).toBeDefined();
    expect(screen.getByText(/During business hours only/)).toBeDefined();
  });

  it("saves each switch on its own", () => {
    render(<TeamNotificationsCard />);
    fireEvent.click(screen.getByRole("switch", { name: /Tell the whole crew/ }));
    expect(mutate.mock.calls[0][0]).toEqual({ lead_chase_crew_enabled: true });
    fireEvent.click(screen.getByRole("switch", { name: "Show message text on lock screens" }));
    expect(mutate.mock.calls[1][0]).toEqual({ push_include_content: false });
  });
});
