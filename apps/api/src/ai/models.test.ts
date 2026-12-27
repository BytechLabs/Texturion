import { describe, expect, it } from "vitest";

import {
  VOICEMAIL_INTAKE_FALLBACK_MODEL,
  VOICEMAIL_INTAKE_MODEL,
} from "../calls/voicemail-intake";
import {
  SUGGEST_REPLY_FALLBACK_MODEL,
  SUGGEST_REPLY_MODEL,
} from "../messaging/reply-suggestions";
import {
  THREAD_SUMMARY_FALLBACK_MODEL,
  THREAD_SUMMARY_MODEL,
} from "../messaging/thread-summary";
import { ENRICHMENT_FALLBACK_MODEL, ENRICHMENT_MODEL } from "../tasks/enrichment";
import { GEMMA_MODEL, LLAMA_MODEL, textInput } from "./models";

describe("Lou's text models", () => {
  it.each([
    ["enrichment", ENRICHMENT_MODEL, ENRICHMENT_FALLBACK_MODEL],
    ["reply drafts", SUGGEST_REPLY_MODEL, SUGGEST_REPLY_FALLBACK_MODEL],
    ["catch-up", THREAD_SUMMARY_MODEL, THREAD_SUMMARY_FALLBACK_MODEL],
    ["voicemail intake", VOICEMAIL_INTAKE_MODEL, VOICEMAIL_INTAKE_FALLBACK_MODEL],
  ])("%s survives the retirement of either model", (_feature, model, fallback) => {
    expect(new Set([model, fallback])).toEqual(new Set([GEMMA_MODEL, LLAMA_MODEL]));
  });

  it("asks Gemma to answer without thinking first", () => {
    const messages = [{ role: "user" as const, content: "hi" }];
    expect(textInput(GEMMA_MODEL, messages, 128)).toEqual({
      messages,
      max_tokens: 128,
      chat_template_kwargs: { enable_thinking: false },
    });
    expect(textInput(LLAMA_MODEL, messages, 128)).toEqual({ messages, max_tokens: 128 });
  });
});
