import type { Locale } from "./locale";

/**
 * A platform's locale tag, read as one of ours — or null when it is neither.
 *
 * Null rather than English on purpose: "this device says nothing we recognise"
 * has to fall through to the workspace, and returning English here would stop
 * that and quietly override a French business's own setting with a default.
 */
export function normalizeDeviceLocale(tag: string | null | undefined): Locale | null {
  if (typeof tag !== "string") return null;
  const primary = tag.replaceAll("_", "-").split("-")[0]?.toLowerCase();
  if (primary === "fr") return "fr-CA";
  if (primary === "en") return "en";
  return null;
}
