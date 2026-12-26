/** What Resend answers to a send: one id, or one for each message of a batch. */
export function resendAnswer(body: unknown, id = "email_1"): unknown {
  return Array.isArray(body) ? { data: body.map(() => ({ id })) } : { id };
}

/** A send as its caller made it: one email, with everybody it went to. */
export function sentTogether<T extends { to: string[] }>(body: T | T[]): T {
  const messages = Array.isArray(body) ? body : [body];
  return { ...messages[0], to: messages.flatMap(({ to }) => to) };
}
