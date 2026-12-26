const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** An id read from the address bar, or null when it is not one. */
export function uuidOrNull(value: string | null | undefined): string | null {
  return isUuid(value) ? value : null;
}
