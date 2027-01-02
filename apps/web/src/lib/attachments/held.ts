import { ApiError } from "@/lib/api/error";

/**
 * #317: is this failure "the file is held" rather than "the mint failed"?
 *
 * `forbidden` is unambiguous on this route. A file hidden by number access
 * (#106) returns not_found on purpose — hiding its existence — so the only way
 * to get a 403 from the URL mint is a reported file.
 */
export function heldReason(error: unknown): string | null {
  return error instanceof ApiError && error.code === "forbidden"
    ? error.message
    : null;
}
