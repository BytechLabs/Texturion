/** An emailed invite is opened by its id. A link the inviter passed on carries a 43-character secret. */
export const isInviteLink = (invite: string) => /^[\w-]{43}$/.test(invite);

const INVITE_PATH = /^\/invite\/(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[\w-]{43})$/i;

/** The path of an invitation, or null for anything else. */
export function invitePath(path: string | null | undefined): string | null {
  return path && INVITE_PATH.test(path) ? path : null;
}

/** The secret in the path of a link invitation, or null for an emailed one. */
export function linkToken(path: string | null): string | null {
  const invite = path?.replace("/invite/", "") ?? "";
  return isInviteLink(invite) ? invite : null;
}
