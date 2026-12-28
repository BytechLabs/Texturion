interface Sends<Change, Answer> {
  mutateAsync: (change: Change) => Promise<Answer>;
}

interface Heard<Answer> {
  onSuccess?: (answer: Answer) => void;
  onError?: (error: unknown) => void;
}

/**
 * Sends a change and always hears back. `mutate(change, { onError })` only listens to the
 * newest change, and stops when the row or panel that sent it is gone, so a quick second
 * press left an earlier failure unsaid.
 */
export function sendEach<Change, Answer>(mutation: Sends<Change, Answer>, change: Change, heard: Heard<Answer>): void {
  void hear(mutation.mutateAsync(change), heard);
}

async function hear<Answer>(sent: Promise<Answer>, { onSuccess, onError }: Heard<Answer>) {
  let answer: Answer;
  try {
    answer = await sent;
  } catch (error) {
    onError?.(error);
    return;
  }
  onSuccess?.(answer);
}
