/**
 * How a phone number is shown: `(416) 555-0182`. The grouping is the same in both languages,
 * because Quebec writes its numbers exactly as Ohio does.
 */
export function formatPhone(e164: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (!match) return e164;
  return `(${match[1]}) ${match[2]}-${match[3]}`;
}
