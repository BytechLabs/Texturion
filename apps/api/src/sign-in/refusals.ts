/** A sign-in refusal, with the codes the apps already know. */
export class RefusalError extends Error {
  readonly status: number;
  readonly code: string;
  /** Anything else the apps read from this one. */
  readonly more: Record<string, unknown>;

  constructor(status: number, code: string, message: string, more: Record<string, unknown> = {}) {
    super(message);
    this.name = "RefusalError";
    this.status = status;
    this.code = code;
    this.more = more;
  }

  toResponse(): Response {
    return Response.json(
      { code: this.status, error_code: this.code, msg: this.message, ...this.more },
      { status: this.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export const invalid = (message: string) => new RefusalError(400, "validation_failed", message);

export const sessionEnded = () =>
  new RefusalError(403, "session_not_found", "Session from session_id claim in JWT does not exist");

export const needsSecondFactor = () =>
  new RefusalError(401, "insufficient_aal", "AAL2 session is required to do this when MFA is enabled.");

export const tooManyTries = () =>
  new RefusalError(429, "over_request_rate_limit", "Request rate limit reached");

export const tooManyEmails = () =>
  new RefusalError(
    429,
    "over_email_send_rate_limit",
    "For security purposes, you can only request this once every 60 seconds.",
  );

export const banned = () => new RefusalError(403, "user_banned", "User is banned");

export const codeRefused = () =>
  new RefusalError(403, "otp_expired", "Token has expired or is invalid");
