import { fetchInputUrl } from "./test-support";
import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "./core";
import { ApiError, parseErrorBody } from "./error";
import { scheduledQuietHour } from "./scheduled-messages";

function jsonResponse(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeClient(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  token: string | null = "test-token",
) {
  const fetchSpy = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) =>
      handler(fetchInputUrl(input), init),
  );
  const request = createApiClient({
    baseUrl: "https://api.loonext.test",
    getAccessToken: async () => token,
    fetch: fetchSpy,
  });
  return { request, fetchSpy };
}

describe("ApiError envelope parsing (SPEC §7)", () => {
  it.each([
    ["03", 3],
    ["00", 0],
    ["23", 23],
    ["24", null],
    ["", null],
    [undefined, null],
  ])("reads the planned quiet-hours hour %s", (hour, expected) => {
    const error = parseErrorBody(409, {
      error: {
        code: "quiet_hours_confirmation_required",
        message: "That falls in quiet hours.",
        ...(hour !== undefined && {
          message_key: "apiRefusals.scheduledTextQuietHours",
          message_vars: { hour },
        }),
      },
    });
    expect(scheduledQuietHour(error)).toBe(expected);
  });

  it("maps every stable code from the envelope", () => {
    const error = parseErrorBody(403, {
      error: { code: "registration_pending", message: "US texting pending." },
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe("registration_pending");
    expect(error.message).toBe("US texting pending.");
    expect(error.status).toBe(403);
  });

  it("keeps the message but flags unknown codes as internal_error", () => {
    const error = parseErrorBody(418, {
      error: { code: "teapot", message: "I'm a teapot." },
    });
    expect(error.code).toBe("internal_error");
    expect(error.message).toBe("I'm a teapot.");
  });

  it("falls back to internal_error for non-envelope bodies", () => {
    const error = parseErrorBody(502, "<html>Bad Gateway</html>");
    expect(error.code).toBe("internal_error");
    expect(error.status).toBe(502);
    expect(error.message).toMatch(/try again/i);
  });

  it("marks deterministic failures as non-retryable and 429/500 as retryable", () => {
    expect(
      parseErrorBody(409, { error: { code: "conflict", message: "x" } })
        .retryable,
    ).toBe(false);
    expect(
      parseErrorBody(429, { error: { code: "rate_limited", message: "x" } })
        .retryable,
    ).toBe(true);
    expect(parseErrorBody(500, null).retryable).toBe(true);
  });

  it("throws the parsed ApiError from the client on a non-2xx response", async () => {
    const { request } = makeClient(() =>
      jsonResponse(402, {
        error: {
          code: "usage_cap_reached",
          message: "You hit your usage cap.",
        },
      }),
    );
    await expect(request("/v1/messages/send")).rejects.toMatchObject({
      name: "ApiError",
      code: "usage_cap_reached",
      status: 402,
      message: "You hit your usage cap.",
    });
  });
});

describe("api client request building (G12)", () => {
  it("injects Authorization, X-Company-Id, and Idempotency-Key headers", async () => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(200, {}));
    await request("/v1/messages/send", {
      method: "POST",
      companyId: "company-1",
      idempotencyKey: "key-123",
      body: { conversation_id: "c1", body: "hi" },
    });
    const [[url, init]] = fetchSpy.mock.calls;
    expect(fetchInputUrl(url)).toBe("https://api.loonext.test/v1/messages/send");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-token");
    expect(headers["X-Company-Id"]).toBe("company-1");
    expect(headers["Idempotency-Key"]).toBe("key-123");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(
      JSON.stringify({ conversation_id: "c1", body: "hi" }),
    );
  });

  it("serializes searchParams and drops undefined values", async () => {
    const { request, fetchSpy } = makeClient(() =>
      jsonResponse(200, { data: [], next_cursor: null }),
    );
    await request("/v1/conversations", {
      companyId: "company-1",
      searchParams: { status: "open", q: undefined, unread: true },
    });
    const url = new URL(fetchInputUrl(fetchSpy.mock.calls[0][0]));
    expect(url.searchParams.get("status")).toBe("open");
    expect(url.searchParams.get("unread")).toBe("true");
    expect(url.searchParams.has("q")).toBe(false);
  });

  it("returns undefined for 204 responses", async () => {
    const { request } = makeClient(() => new Response(null, { status: 204 }));
    await expect(
      request("/v1/tags/t1", { method: "DELETE", companyId: "c" }),
    ).resolves.toBeUndefined();
  });

  it("fails fast with unauthorized when there is no session", async () => {
    const { request, fetchSpy } = makeClient(
      () => jsonResponse(200, {}),
      null,
    );
    await expect(request("/v1/me")).rejects.toMatchObject({
      code: "unauthorized",
      status: 401,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  describe("when reading the token fails", () => {
    function clientThrowing(error: unknown) {
      const fetchSpy = vi.fn(async () => jsonResponse(200, {}));
      const request = createApiClient({
        baseUrl: "https://api.loonext.test",
        getAccessToken: async () => {
          throw error;
        },
        fetch: fetchSpy,
      });
      return { request, fetchSpy };
    }

    it("throws a retryable error, not unauthorized, when the refresh was lost to the network", async () => {
      const { request, fetchSpy } = clientThrowing(
        new AuthRetryableFetchError("Failed to fetch", 0),
      );
      const error = await request("/v1/me").catch((error_: unknown) => error_);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: "internal_error", status: 0 });
      expect((error as ApiError).retryable).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();

      // Any other failure passes through untouched.
      const boom = new TypeError("lock lost");
      await expect(clientThrowing(boom).request("/v1/me")).rejects.toBe(boom);
    });
  });

  it("does not set a JSON content type for FormData bodies", async () => {
    const { request, fetchSpy } = makeClient(() =>
      jsonResponse(200, { imported: 0, updated: 0, skipped: 0, errors: [] }),
    );
    const formData = new FormData();
    formData.append("file", "phone\n+14165550100");
    await request("/v1/contacts/import", {
      method: "POST",
      companyId: "company-1",
      formData,
    });
    const [[, init]] = fetchSpy.mock.calls;
    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(init?.body).toBe(formData);
  });
});

describe("a session the API refuses", () => {
  const refused = () =>
    jsonResponse(401, { error: { code: "unauthorized", message: "Sign in again." } });

  function clientWith(
    renewAccessToken: () => Promise<string | null>,
    answer: (token: string | null) => Response,
  ) {
    const onSessionEnded = vi.fn();
    const tokens: (string | null)[] = [];
    const request = createApiClient({
      baseUrl: "https://api.loonext.test",
      getAccessToken: async () => "old",
      renewAccessToken,
      onSessionEnded,
      fetch: async (_input, init) => {
        const token = new Headers(init?.headers).get("Authorization");
        tokens.push(token);
        return answer(token);
      },
    });
    return { request, onSessionEnded, tokens };
  }

  it("ends the session when there is no new token to be had", async () => {
    const { request, onSessionEnded, tokens } = clientWith(async () => null, refused);
    await expect(request("/v1/me")).rejects.toMatchObject({ status: 401 });
    expect(onSessionEnded).toHaveBeenCalledOnce();
    expect(tokens).toEqual(["Bearer old"]);
  });

  it("ends the session when a new token is refused too", async () => {
    const { request, onSessionEnded, tokens } = clientWith(async () => "new", refused);
    await expect(request("/v1/me")).rejects.toMatchObject({ status: 401 });
    expect(onSessionEnded).toHaveBeenCalledOnce();
    expect(tokens).toEqual(["Bearer old", "Bearer new"]);
  });

  it("carries on with a new token when only the old one was stale", async () => {
    const { request, onSessionEnded } = clientWith(
      async () => "new",
      (token) => (token === "Bearer new" ? jsonResponse(200, { ok: true }) : refused()),
    );
    await expect(request("/v1/me")).resolves.toEqual({ ok: true });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("keeps the session when the renewal was lost to the network", async () => {
    const { request, onSessionEnded } = clientWith(async () => {
      throw new AuthRetryableFetchError("offline", 0);
    }, refused);
    await expect(request("/v1/me")).rejects.toMatchObject({ status: 401 });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("keeps the session on a permission refusal", async () => {
    const { request, onSessionEnded } = clientWith(
      async () => null,
      () => jsonResponse(403, { error: { code: "forbidden", message: "No." } }),
    );
    await expect(request("/v1/me")).rejects.toMatchObject({ status: 403 });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });
});

describe("a path that would resolve to another route", () => {
  it.each([
    "/v1/conversations/../billing/pause",
    "/v1/calls/live/%2e%2e/decline",
    "/v1/conversations/./read",
    "/v1/conversations/..",
  ])("is never sent: %s", async (path) => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(200, {}));
    await expect(request(path)).rejects.toMatchObject({ code: "not_found" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not mind dots inside a segment or a query", async () => {
    const { request } = makeClient(() => jsonResponse(200, { ok: true }));
    await expect(request("/v1/files/a..b?next=/../x")).resolves.toEqual({ ok: true });
  });
});
