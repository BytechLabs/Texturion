// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApiClient } from "@/lib/api/core";

import { tryFetch } from "./fetch";
import { COMPANY, FIRST } from "./ids";
import { announce, tryClient } from "./session";

const network = vi.fn<typeof fetch>();
const api = createApiClient({
  baseUrl: "https://api.invalid",
  getAccessToken: async () => (await tryClient.auth.getSession()).data.session?.access_token ?? null,
  fetch: tryFetch,
});

beforeEach(() => vi.stubGlobal("fetch", network));

describe(tryFetch, () => {
  it("answers the app's own client, and never asks the network", async () => {
    const me = await api<{ memberships: { company_id: string }[] }>("/v1/me");
    expect(me.memberships.map(({ company_id }) => company_id)).toStrictEqual([COMPANY]);
    await expect(api("/v1/quotes", { method: "POST", companyId: COMPANY, body: {} })).rejects.toMatchObject({
      status: 403, code: "forbidden", message: "This works once you sign up, not in the sample.",
    });
    await expect(api(`/v1/conversations/${FIRST}/tags/${FIRST}`, { method: "DELETE" })).resolves.toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });

  it("tells only the workspace's own channel, until it is left", () => {
    const heard = vi.fn<(message: { payload: unknown }) => void>();
    const listen = (topic: string) => tryClient.channel(topic).on("broadcast", { event: "message.created" }, heard).subscribe();
    const channel = listen(`company:${COMPANY}`);
    listen(`company:${COMPANY}:number:1`);
    announce("message.created", { message_id: "m1" });
    expect(heard).toHaveBeenCalledExactlyOnceWith({ payload: { message_id: "m1" } });
    void tryClient.removeChannel(channel);
    announce("message.created", { message_id: "m2" });
    expect(heard).toHaveBeenCalledOnce();
  });
});
