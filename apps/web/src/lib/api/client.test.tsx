/** @vitest-environment happy-dom */
/** The app's own API client says what the server refused in the reader's language (#228). */
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { apiErrorsFr } from "@/i18n/sections/apiErrors";
import { apiRefusalsFr } from "@/i18n/sections/apiRefusals";

vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://stub.supabase.local");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "stub-publishable-key");
vi.stubEnv("NEXT_PUBLIC_API_URL", "https://stub-api.local");

vi.mock("@/lib/supabase/browser", () => ({
  getAccessToken: async () => "token",
  renewAccessToken: async () => null,
}));
vi.mock("@/lib/auth/end-session", () => ({ leaveEndedSession: vi.fn() }));

const respond = vi.fn<() => Response>();
vi.stubGlobal("fetch", async () => respond());

const { apiFetch } = await import("./client");
const { createAttachmentUrlBatcher } = await import("./attachment-url-batcher");
const { ApiError } = await import("./error");
const { mentionAwareMessage } = await import("@/lib/messaging/mention-message");

const refuse = (error: object) =>
  respond.mockReturnValueOnce(Response.json({ error }, { status: 422 }));
const refusal = async () => {
  try {
    return await apiFetch<null>("/v1/anything");
  } catch (error) {
    return error as InstanceType<typeof ApiError>;
  }
};

afterEach(cleanup);

it("follows the language the app is in, and changes with it", async () => {
  const paused = { code: "conflict", message: "Your plan is already paused.", message_key: "apiRefusals.billingAlreadyPaused" };
  refuse(paused);
  const app = render(<LocaleProvider userLocale="fr-CA">{null}</LocaleProvider>);
  expect((await refusal())?.message).toBe(apiRefusalsFr.billingAlreadyPaused);
  refuse(paused);
  app.rerender(<LocaleProvider userLocale="en">{null}</LocaleProvider>);
  expect((await refusal())?.message).toBe("Your plan is already paused.");
});

it("says something a French reader can read when the server has no key for it", async () => {
  refuse({ code: "not_found", message: "No such API key." });
  render(<LocaleProvider userLocale="fr-CA">{null}</LocaleProvider>);
  expect((await refusal())?.message).toBe(apiErrorsFr.not_found);
});

it("still knows which mention was refused when the reader reads French", async () => {
  refuse({ code: "validation_failed", message: "mention_user_ids: not a teammate with access to this conversation." });
  render(<LocaleProvider userLocale="fr-CA">{null}</LocaleProvider>);
  const error = await refusal();
  expect(mentionAwareMessage(error!, Object.assign((key: string) => key, { locale: "fr-CA" as const })))
    .toBe("thread.mentionNoAccess");
});

it("says why one file of a batch can't be opened in the reader's language", async () => {
  render(<LocaleProvider userLocale="fr-CA">{null}</LocaleProvider>);
  const load = createAttachmentUrlBatcher((async () => ({
    data: [],
    errors: [{ id: "a", requested_variant: "preview", code: "not_found", message: "No such attachment." }],
  })) as never);
  await expect(load("co-1", "a", "preview")).rejects.toThrow(apiErrorsFr.not_found);
});
