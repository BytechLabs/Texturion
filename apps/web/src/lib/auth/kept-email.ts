let email = "";

/**
 * The email typed on one of the signed-out pages, so the next one starts with
 * it: login, sign up and reset password ask the same person the same thing.
 * It lives in memory and is gone when the page reloads.
 */
export const keptEmail = () => email;

export function keepEmail(typed: string) {
  email = typed;
}
