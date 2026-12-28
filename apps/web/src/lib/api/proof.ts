/**
 * What happens between "that needs proof" and the request going out again.
 *
 * The server asks for a code before it deletes for good or lets somebody in as an admin,
 * and once somebody deletes a lot in an hour. Any screen can meet it, so no screen handles
 * it: the API client stops here, <ProofPrompt> asks, and the same request is sent once more.
 */
import type { HandoverConfirmationKind } from "@loonext/shared";

export interface ProofDemand {
  kind: HandoverConfirmationKind;
  /** The server's own name for what is being proved. */
  action: string;
  companyId: string;
}

/** True once proof was given. A sentence when the person closed the prompt instead. */
export type ProofAnswer = true | string;

interface Waiting {
  demand: ProofDemand;
  answered: Promise<ProofAnswer>;
  answer: (answer: ProofAnswer) => void;
}

let waiting: Waiting | null = null;
let prompts = 0;
const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of listeners) listener();
}

/**
 * Ask, and wait for the answer. Null when nothing on the page can ask. Several requests
 * refused at once share one question.
 */
export async function askForProof(demand: ProofDemand): Promise<ProofAnswer | null> {
  if (prompts === 0) return null;
  if (!waiting) {
    let answer: Waiting["answer"] = () => undefined;
    const answered = new Promise<ProofAnswer>((resolve) => {
      answer = resolve;
    });
    waiting = { demand, answered, answer };
    announce();
  }
  return waiting.answered;
}

export function answerProof(answer: ProofAnswer): void {
  const answered = waiting;
  waiting = null;
  announce();
  answered?.answer(answer);
}

/** For <ProofPrompt>: it can ask from here on. */
export function mountProofPrompt(): () => void {
  prompts += 1;
  return () => {
    prompts -= 1;
  };
}

export const currentProofDemand = (): ProofDemand | null => waiting?.demand ?? null;

export function watchProofDemand(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
