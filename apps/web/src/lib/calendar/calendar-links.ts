/** The same address, in the form a calendar app opens itself. */
function webcalAddress(feedUrl: string): string {
  return feedUrl.replace(/^https?:/, "webcal:");
}

/** Where a new calendar link can be added with one press, in the browser this person uses. */
export function calendarAddLinks(
  feedUrl: string,
  userAgent: string,
): { google: string | null; apple: string | null } {
  const isPhone = /\b(?:iPhone|iPad|Android)\b/.test(userAgent);
  const isApple = /\b(?:iPhone|iPad|Macintosh)\b/.test(userAgent);
  const webcal = webcalAddress(feedUrl);
  return {
    // Google only adds a calendar by its address on a computer.
    google: isPhone
      ? null
      : `https://www.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
    apple: isApple ? webcal : null,
  };
}
