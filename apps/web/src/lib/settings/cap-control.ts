/**
 * Overage-cap arithmetic for /settings/usage (G8, SPEC §2).
 *
 * #42 honesty: there is no "no cap" any more. The API clamps a null cap to 10
 * (PATCH /v1/company) and the DB rejects anything outside (0, 10]
 * (companies_overage_cap_range CHECK, 20260704110000_hard_overage_ceiling.sql),
 * so the largest preset is the hard 10× ceiling and is labelled as such —
 * sending ALWAYS pauses at 10× included, and the UI must never promise
 * otherwise.
 */

/** The un-defeatable ceiling — mirrors the API clamp + DB CHECK ((0, 10]). */
export const MAX_CAP_MULTIPLIER = 10;

/**
 * `companies.overage_cap_multiplier` arrives as a Postgres numeric — the API
 * passes it through as a number OR a string ("3.00"). Normalize to a plain
 * number. The column is NOT NULL with CHECK (0, 10], so null/garbage can only
 * mean pre-migration data or a malformed payload — resolve it to the 10× hard
 * ceiling, exactly like the API resolves a null write.
 */
export function normalizeMultiplier(
  value: number | string | null | undefined,
): number {
  if (value === null || value === undefined) return MAX_CAP_MULTIPLIER;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0
    ? Math.min(n, MAX_CAP_MULTIPLIER)
    : MAX_CAP_MULTIPLIER;
}

/**
 * Total segments allowed per period under a cap — mirrors GET /v1/usage:
 * `Math.round(included × multiplier)`. `null` resolves to the 10× ceiling
 * (there is no uncapped state; the API clamps null to 10).
 */
export function capSegments(
  includedSegments: number,
  multiplier: number | null,
): number {
  return Math.round(
    includedSegments * (multiplier ?? MAX_CAP_MULTIPLIER),
  );
}
