import type { AwayEmergencyNotice } from "@loonext/shared";

/** Where the away message and the emergency alert disagree. */
export function EmergencyNotice({ notice }: { notice: AwayEmergencyNotice | null }) {
  if (!notice) return null;
  return notice.tone === "warn" ? (
    <p role="alert" className="rounded-md bg-warning/10 px-3 py-2 text-sm">
      {notice.text}
    </p>
  ) : (
    <p className="text-xs text-muted-foreground">{notice.text}</p>
  );
}
