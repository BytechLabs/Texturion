/** Which kind of thing the line under the name leads with, told by its colour before a word is read (D245). */
export type LeadTone = "good" | "today" | "late" | "note" | "plain";

/** What the line leads with, so the same thing in the panel carries the same colour. */
export interface Pressing {
  id: string;
  tone: LeadTone;
}

export const LEAD_TONES: Record<LeadTone, string> = {
  good: "bg-app-bubble-in text-app-ink",
  today: "bg-app-today text-app-today-ink",
  late: "bg-app-late text-app-late-ink",
  note: "bg-app-note text-app-note-ink",
  plain: "bg-app-paper text-app-ink",
};
