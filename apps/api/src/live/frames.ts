/**
 * The messages the apps' live connection is written in: Phoenix channels, which
 * supabase-js and both phone apps already speak. Version 1 sends an object,
 * version 2 the same five things as a list.
 */
export interface Frame {
  joinRef: string | null;
  ref: string | null;
  topic: string;
  event: string;
  payload: Record<string, unknown>;
}

export type FrameVersion = 1 | 2;

const text = (value: unknown): string | null =>
  typeof value === "string" || typeof value === "number" ? String(value) : null;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One message from a device, or null for anything that isn't one. */
export function readFrame(version: FrameVersion, message: string): Frame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  let parts: unknown[];
  if (version === 2) {
    if (!Array.isArray(parsed)) return null;
    parts = parsed;
  } else {
    if (!isObject(parsed)) return null;
    parts = [parsed.join_ref, parsed.ref, parsed.topic, parsed.event, parsed.payload];
  }
  const [joinRef, ref, topic, event, payload] = parts;
  if (typeof topic !== "string" || typeof event !== "string") return null;
  return {
    joinRef: text(joinRef),
    ref: text(ref),
    topic,
    event,
    payload: isObject(payload) ? payload : {},
  };
}

export function writeFrame(version: FrameVersion, frame: Frame): string {
  const { joinRef, ref, topic, event, payload } = frame;
  return JSON.stringify(
    version === 2
      ? [joinRef, ref, topic, event, payload]
      : { join_ref: joinRef, ref, topic, event, payload },
  );
}
