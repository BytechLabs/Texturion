// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { keys } from "./keys";
import { useRetryMessage } from "./messages";

const api = vi.hoisted(() => vi.fn<(path: string) => Promise<unknown>>());

vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("@/lib/i18n/provider", () => ({ useT: () => (key: string) => key }));
vi.mock("./client", () => ({ apiFetch: api }));

afterEach(cleanup);

it("is on its way until every list that called it lost has been read again", async () => {
  api.mockResolvedValue({ id: "message-1", attachments: [] });
  const client = new QueryClient();
  const reads = [keys.forYou("company-1"), keys.payments.owed("company-1"), keys.quotes.all("company-1")];
  for (const key of reads) client.setQueryData(key, {});
  let read = (): void => {};
  const invalidate = vi.spyOn(client, "invalidateQueries").mockReturnValue(
    new Promise<void>((resolve) => {
      read = resolve;
    }),
  );
  const { result } = renderHook(() => useRetryMessage(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });

  result.current.mutate({ conversationId: "conversation-1", messageId: "message-1" });
  await waitFor(() => expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(expect.arrayContaining(reads)));
  expect(result.current.isPending).toBe(true);

  read();
  await waitFor(() => expect(result.current.isPending).toBe(false));
});
