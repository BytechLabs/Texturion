import {
  areaCodeRegionAliases,
  areaCodeRegionName,
  areaCodeRegionNames,
} from "./area-code-names";
import { cityNpaMatches, normalizePlaceSearch } from "./city-npas";
import type { Locale } from "./locale";
import { NANP_AREA_CODES } from "./nanp";
import type { NanpCountry, NanpGeographicEntry } from "./nanp";

/**
 * Area-code picker search (DESIGN.md G7 step 2): type a city, state/province,
 * or code → "(416) — Ontario"-style hints, powered by the shared NANP table
 * (code → { country, region, timezone }) plus a curated metro-name → NPA index
 * (./city-npas.ts). Region codes expand to full names; typing a major city
 * name (Houston, Calgary, Charlotte…) surfaces the NPAs that actually serve it
 * via the curated index, with the IANA timezone-city name as a last-resort
 * fallback for anything the curated list misses.
 *
 * #228: display names come from the locale catalogue, while search deliberately
 * matches BOTH catalogue spellings. A French reader sees "Québec" and can type
 * either "Québec" or "Quebec"; switching language changes the label without
 * throwing away the place name someone already knows.
 */

export function regionName(
  country: NanpCountry,
  region: string,
  locale: Locale,
): string {
  return areaCodeRegionName(country, region, locale);
}

/** All supported states, provinces, and territories, labelled for this reader. */
export function regionNames(
  country: NanpCountry,
  locale: Locale,
): Readonly<Record<string, string>> {
  return areaCodeRegionNames(country, locale);
}

export interface AreaCodeHint {
  code: string;
  country: NanpCountry;
  /** USPS state / Canada Post province code. */
  region: string;
  regionName: string;
  /** "(416) — Ontario" (G7 hint style). */
  label: string;
}

/** "America/New_York" → "new york" (search matching only, never displayed). */
function timezoneCity(timezone: string): string {
  const city = timezone.split("/").pop() ?? "";
  return normalizePlaceSearch(city.replaceAll('_', " "));
}

function toHint(
  code: string,
  entry: NanpGeographicEntry,
  locale: Locale,
): AreaCodeHint {
  const name = regionName(entry.country, entry.region, locale);
  return {
    code,
    country: entry.country,
    region: entry.region,
    regionName: name,
    label: `(${code}) · ${name}`,
  };
}

/** Geographic codes for one country, ascending — the pickable universe. */
export function areaCodesForCountry(
  country: NanpCountry,
  locale: Locale,
): AreaCodeHint[] {
  return Object.entries(NANP_AREA_CODES)
    .filter(
      (pair): pair is [string, NanpGeographicEntry] =>
        pair[1].geographic && pair[1].country === country,
    )
    .map(([code, entry]) => toHint(code, entry, locale))
    .toSorted((a, b) => a.code.localeCompare(b.code));
}

/**
 * Rank: exact/prefix code match → curated metro-name match → region-name
 * starts-with → either-language region-name / region-code match →
 * timezone-city match.
 * Empty/whitespace queries return [] (the picker shows its own prompt instead
 * of 300+ rows). A null country searches both; `first` breaks ties between them.
 */
export function searchAreaCodes(
  query: string,
  country: NanpCountry | null,
  locale: Locale,
  { limit = 8, first }: { limit?: number; first?: NanpCountry } = {},
): AreaCodeHint[] {
  const q = normalizePlaceSearch(query);
  if (q.length === 0) return [];

  const digits = /^\d{1,3}$/.test(q) ? q : null;
  // Curated metro-name → NPA hits.
  const cityCodes = digits ? new Set<string>() : new Set(cityNpaMatches(q));
  const ranked: { hint: AreaCodeHint; rank: number }[] = [];

  for (const [code, entry] of Object.entries(NANP_AREA_CODES)) {
    if (!entry.geographic || (country !== null && entry.country !== country)) continue;
    const localizedName = normalizePlaceSearch(
      regionName(entry.country, entry.region, locale),
    );
    const aliases = areaCodeRegionAliases(entry.country, entry.region).map(
      normalizePlaceSearch,
    );

    let rank: number | null = null;
    if (digits) {
      if (code.startsWith(digits)) rank = code === digits ? 0 : 1;
    } else if (cityCodes.has(code)) {
      rank = 2;
    } else if (localizedName.startsWith(q)) {
      rank = 3;
    } else if (aliases.some((name) => name.startsWith(q))) {
      rank = 4;
    } else if (
      aliases.some((name) => name.includes(q)) ||
      entry.region.toLowerCase() === q
    ) {
      rank = 5;
    } else if (timezoneCity(entry.timezone).includes(q)) {
      rank = 6;
    }
    if (rank !== null) {
      ranked.push({ hint: toHint(code, entry, locale), rank });
    }
  }

  const away = (hint: AreaCodeHint) => Number(hint.country !== first);
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      away(a.hint) - away(b.hint) ||
      a.hint.code.localeCompare(b.hint.code),
  );
  return ranked.slice(0, limit).map((r) => r.hint);
}

/** Lookup a picked code, in one country or (null) in either. */
export function areaCodeHint(
  code: string,
  country: NanpCountry | null,
  locale: Locale,
): AreaCodeHint | null {
  const entry = NANP_AREA_CODES[code];
  if (!entry?.geographic) return null;
  if (country !== null && entry.country !== country) return null;
  return toHint(code, entry, locale);
}

/** The first area codes assigned all have a 0 or 1 in the middle. */
function isOriginalAreaCode(code: string): boolean {
  return code[1] === "0" || code[1] === "1";
}

/**
 * The area code a business in this place would expect, or null when the place has several
 * and nothing says which.
 */
export function areaCodeNear(place: { country?: string; region?: string; city?: string }): string | null {
  const isHere = (code: string) => {
    const entry = NANP_AREA_CODES[code];
    return entry.geographic && entry.country === place.country && entry.region === place.region;
  };
  const inCity = cityNpaMatches(place.city ?? "").find(isHere);
  if (inCity) return inCity;
  const original = Object.keys(NANP_AREA_CODES).filter((code) => isHere(code) && isOriginalAreaCode(code));
  return original.length === 1 ? original[0] : null;
}
