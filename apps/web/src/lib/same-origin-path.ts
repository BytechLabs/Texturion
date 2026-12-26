/** A second slash right after the first, plain or percent-encoded. */
const LEADING_DOUBLE_SLASH = /^\/(?:[/\\]|%2f|%5c)/i;

/** Tabs, line breaks and spaces are dropped by the URL parser; `\` becomes `/`. */
function hasRewrittenCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x5C) return true;
  }
  return false;
}

/**
 * The normalised path, query and hash of a link into this app, or null when it
 * could lead anywhere else. The path is checked again after parsing, because
 * `.` and `..` segments can leave it starting with two slashes.
 */
export function sameOriginPath(value: unknown, origin: string): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || hasRewrittenCharacter(value)) {
    return null;
  }
  const url = URL.parse(value, origin);
  if (!url || url.origin !== origin || LEADING_DOUBLE_SLASH.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}
