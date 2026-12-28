/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { sendEach } from "./send-each";

afterEach(cleanup);

it("hears a change that failed after a second one, and after its row is gone", async () => {
  const answers: PromiseWithResolvers<string>[] = [];
  const onError = vi.fn();
  function Row() {
    const save = useMutation({
      mutationFn: (_name: string) => {
        const answer = Promise.withResolvers<string>();
        answers.push(answer);
        return answer.promise;
      },
    });
    return ["first", "second"].map((name) => (
      <button key={name} type="button" onClick={() => sendEach(save, name, { onError: () => onError(name) })}>{name}</button>
    ));
  }
  const page = render(<QueryClientProvider client={new QueryClient()}><Row /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "first" }));
  fireEvent.click(screen.getByRole("button", { name: "second" }));
  await waitFor(() => expect(answers).toHaveLength(2));
  page.unmount();
  answers[0].reject(new Error("refused"));
  answers[1].resolve("saved");
  await waitFor(() => expect(onError.mock.calls).toEqual([["first"]]));
});
