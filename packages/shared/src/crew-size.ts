/**
 * #370: how big the crew is. Signup stopped asking (D178). The API still takes
 * an answer from a page left open on the older form, and stored ones stay
 * readable in reporting.
 */
export const CREW_SIZE_BUCKETS = ["solo", "2_3", "4_10", "11_plus"] as const;

export type CrewSizeBucket = (typeof CREW_SIZE_BUCKETS)[number];
