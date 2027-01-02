import { normalizeNanpInput } from "./nanp";

/**
 * The business details US carriers check, in the one form they take. Each
 * answers null for something they would turn down, so it can be put right
 * while the person is still typing and not days after they paid.
 */
type Country = "US" | "CA";

/** "12-3456789" in the US. In Canada the first nine digits of a business number. */
export function registrationTaxId(country: Country, typed: string): string | null {
  const id = typed.replaceAll(/[\s\u2010-\u2015-]/g, "").toUpperCase();
  if (country === "US") return /^\d{9}$/.test(id) ? `${id.slice(0, 2)}-${id.slice(2)}` : null;
  const business = /^(\d{9})(?:R[A-Z]\d{4})?$/.exec(id);
  // A company without a business number may give its incorporation number.
  return business?.[1] ?? (/^[0-9A-Z]{8,15}$/.test(id) ? id : null);
}

/** Five digits in the US, "A1A 1A1" in Canada. */
export function registrationPostalCode(country: Country, typed: string): string | null {
  const code = typed.replaceAll(/[\s-]/g, "").toUpperCase();
  if (country === "US") return /^(\d{5})(?:\d{4})?$/.exec(code)?.[1] ?? null;
  return /^[A-CEGHJ-NPR-TVXY]\d[A-Z]\d[A-Z]\d$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : null;
}

/** "+15125550182" */
export function registrationPhone(typed: string): string | null {
  return normalizeNanpInput(typed);
}
