/**
 * Two Workers AI text models, so Lou keeps working when Cloudflare retires one.
 *
 * Cloudflare removes models on a few weeks' notice, and a removed model rejects
 * every request. Each text feature names one of these as its model and the other
 * as its fallback. Rates are in `billing/workers-ai-prices.ts`.
 */
export const GEMMA_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const LLAMA_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * One request, in the shape `model` takes. Gemma can think before it answers,
 * and on these short replies the thinking would use up the whole answer.
 */
export function textInput(
  model: string,
  messages: readonly ModelMessage[],
  maxTokens: number,
): Record<string, unknown> {
  return {
    messages,
    max_tokens: maxTokens,
    ...(model === GEMMA_MODEL
      ? { chat_template_kwargs: { enable_thinking: false } }
      : {}),
  };
}
