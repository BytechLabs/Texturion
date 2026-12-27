/** @vitest-environment happy-dom */
/** The line a crew member reads when a teammate was quicker (#244, #228). */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";

import { AlertBanner } from "./alert-banner";

vi.mock("@/lib/api/on-call", () => ({
  useAcknowledgeAlert: () => ({
    isPending: false,
    mutateAsync: async () => ({ outcome: "already_acknowledged" }),
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(cleanup);

it("says somebody else has it in the reader's own language", async () => {
  render(
    <LocaleProvider userLocale="fr-CA">
      <AlertBanner
        alert={{ id: "alert-1", kind: "missed_call", on_call_user_id: null, on_call_name: null }}
        conversationId="conv-1"
        viewerId="user-1"
      />
    </LocaleProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Quelqu'un d'autre s'en occupe"));
});
