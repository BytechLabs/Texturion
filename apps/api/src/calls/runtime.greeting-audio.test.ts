/** #309: which recording a caller hears, across the number and its workspace. */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { stubRoute } from "../test/messaging-support";
import { completeEnv, stubFetch } from "../test/support";
import { createSessionRuntime } from "./runtime";

const env: Env = completeEnv();
const COMPANY_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const NUMBER_ID = "550e8400-e29b-41d4-a716-446655440000";

type Machine = Parameters<ReturnType<typeof createSessionRuntime>["greetingAudioUrl"]>[0];

interface GreetingRow {
  voicemail_greeting?: string | null;
  voicemail_greeting_id?: string | null;
  after_hours_greeting_id?: string | null;
}

/** The id of the recording that plays, or null when the written words are read aloud. */
async function playedRecording(
  number: GreetingRow,
  company: GreetingRow,
  afterHours = false,
): Promise<string | null> {
  const nothingChosen = { voicemail_greeting_id: null, after_hours_greeting_id: null };
  stubFetch(
    stubRoute(
      () => true,
      ({ url }) => {
        if (url.pathname.endsWith("/phone_numbers")) return [{ ...nothingChosen, ...number }];
        if (url.pathname.endsWith("/companies")) return [{ ...nothingChosen, ...company }];
        if (url.pathname.endsWith("/voicemail_greetings")) {
          return [{ storage_path: url.searchParams.get("id")?.replace("eq.", "") }];
        }
        return { signedURL: url.pathname };
      },
    ).route,
  );
  const machine = { phoneNumberId: NUMBER_ID, companyId: COMPANY_ID, afterHours };
  const audioUrl = await createSessionRuntime(env).greetingAudioUrl(machine as Machine);
  return audioUrl?.split("/").at(-1) ?? null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("#309 the recording a caller hears", () => {
  it("plays the workspace's recording on a number with nothing of its own", async () => {
    await expect(playedRecording({}, { voicemail_greeting_id: "workspace" })).resolves.toBe(
      "workspace",
    );
  });

  it("keeps a number's own written words over the workspace's recording", async () => {
    const number = { voicemail_greeting: "You've reached our night desk." };
    const company = { voicemail_greeting_id: "workspace" };
    await expect(playedRecording(number, company)).resolves.toBeNull();
    await expect(playedRecording(number, company, true)).resolves.toBeNull();
  });

  it("plays a number's own recording even when it also has written words", async () => {
    const number = { voicemail_greeting: "You've reached us.", voicemail_greeting_id: "line" };
    await expect(
      playedRecording(number, { voicemail_greeting_id: "workspace" }),
    ).resolves.toBe("line");
  });

  it("plays the after-hours recording outside business hours only", async () => {
    const company = { voicemail_greeting_id: "day", after_hours_greeting_id: "night" };
    await expect(playedRecording({}, company)).resolves.toBe("day");
    await expect(playedRecording({}, company, true)).resolves.toBe("night");
  });
});
