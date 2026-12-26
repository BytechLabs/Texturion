/** Which kind of thing the line under the name leads with, told by its colour before a word is read (D245). */
export type LeadTone = "good" | "today" | "failed" | "late" | "note" | "plain";

/** What the line leads with, so the same thing in the panel carries the same colour and says the same words. */
export interface Pressing {
  id: string;
  /** It can wait, so what it leads with says nothing its own row doesn't. */
  quiet?: boolean;
  tone: LeadTone;
  title: string;
  detail: string;
  /** The one button for it. Without one, what there is to do is in its row's menu. */
  action?: object;
}

export const LEAD_TONES: Record<LeadTone, string> = {
  good: "bg-app-bubble-in text-app-ink",
  today: "bg-app-today text-app-today-ink",
  failed: "bg-app-failed text-app-failed-ink",
  late: "bg-app-late text-app-late-ink",
  note: "bg-app-note text-app-note-ink",
  plain: "bg-app-paper text-app-ink",
};
