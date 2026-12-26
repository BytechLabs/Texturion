/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useUpdateAiSettings } from "./ai-settings";
import { keys } from "./keys";
import type { CompanyAiSettings } from "./types";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("./client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co_1" }));

const SAVED: CompanyAiSettings = {
  enrich_task_address: true,
  enrich_task_due: true,
  suggest_replies: true,
  business_description: "We paint houses.",
  transcribe_voicemail: true,
  voicemail_intake: false,
  call_wrapup: true,
  summarize_threads: true,
  ask_lou: true,
};

function mount() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData(keys.aiSettings("co_1"), SAVED);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({ first: useUpdateAiSettings(), second: useUpdateAiSettings() }),
    { wrapper },
  );
  return { result, shown: () => client.getQueryData<CompanyAiSettings>(keys.aiSettings("co_1")) };
}

afterEach(() => apiFetch.mockReset());

describe(useUpdateAiSettings, () => {
  it("sends every setting, so a second change carries the first", async () => {
    apiFetch.mockResolvedValue(SAVED);
    const { result } = mount();
    act(() => result.current.first.mutate({ suggest_replies: false }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledOnce());
    act(() => result.current.second.mutate({ call_wrapup: false }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(apiFetch.mock.calls[1][1].body).toStrictEqual({
      ...SAVED,
      suggest_replies: false,
      call_wrapup: false,
    });
  });

  it("takes back only the change that failed", async () => {
    apiFetch.mockResolvedValueOnce(SAVED).mockRejectedValueOnce(new Error("offline"));
    const { result, shown } = mount();
    act(() => result.current.first.mutate({ suggest_replies: false }));
    await waitFor(() => expect(result.current.first.isSuccess).toBe(true));
    act(() => result.current.second.mutate({ call_wrapup: false }));
    await waitFor(() => expect(result.current.second.isError).toBe(true));
    expect(shown()).toStrictEqual({ ...SAVED, suggest_replies: false });
  });
});
