// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RejectionNotice } from "@/components/settings/rejection-notice";
import { ReportProblemButton } from "@/components/support/report-problem-button";
import { ApiError } from "@/lib/api/error";
import { recordClientError } from "@/lib/observability/recent-errors";

import HelpPage from "./page";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

beforeEach(() => {
  apiFetch.mockResolvedValue({ reply_to: "dana@crew.test" });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show(node: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Send us a message" });
const send = () => screen.getByRole<HTMLButtonElement>("button", { name: "Send message" });

describe(HelpPage, () => {
  it("sends the message and what failed lately, and says where the reply goes", async () => {
    recordClientError("GET /v1/usage 500");
    show(<HelpPage />);
    expect(send().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "  Texts stopped arriving. " } });
    fireEvent.click(send());

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Message sent. We'll reply to dana@crew.test.");
    });
    const [[path, request]] = apiFetch.mock.calls;
    expect(path).toBe("/v1/support");
    expect(request.body).toMatchObject({ message: "Texts stopped arriving.", platform: "web" });
    expect(request.body.recent_errors[0]).toContain("GET /v1/usage 500");
    expect(field().value).toBe("");
  });

  it("keeps the words when they did not go out", async () => {
    apiFetch.mockRejectedValue(new ApiError("rate_limited", "Wait a minute.", 429));
    show(<HelpPage />);
    fireEvent.change(field(), { target: { value: "Texts stopped arriving." } });
    fireEvent.click(send());
    await waitFor(() => {
      expect(screen.queryByText("Wait a minute.")).not.toBeNull();
    });
    expect(field().value).toBe("Texts stopped arriving.");
  });

  it("says we reply by email, never how soon, and what is sent along", () => {
    show(<HelpPage />);
    expect(screen.queryByText(/We reply by email\./)).not.toBeNull();
    expect(screen.queryByText(/We reply by email within/)).toBeNull();
    expect(screen.queryByText(/To send a photo, reply to that email\./)).not.toBeNull();
    expect(screen.queryByText(/Your app version and any recent errors/)).not.toBeNull();
  });
});

describe(ReportProblemButton, () => {
  it("can be sent without a word, and closes", async () => {
    show(<ReportProblemButton about="usage_cap" label="Report this" />);
    fireEvent.click(screen.getByRole("button", { name: "Report this" }));
    fireEvent.click(send());
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(apiFetch.mock.calls[0][1].body).toMatchObject({ message: "", about: "usage_cap" });
  });

  it("says it is a stuck registration", async () => {
    show(<RejectionNotice reason={null} submissionCount={2} formRef={{ current: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Get help from us" }));
    fireEvent.click(send());
    await waitFor(() => {
      expect(apiFetch.mock.calls[0]?.[1].body).toMatchObject({ about: "registration_rejected" });
    });
  });
});
