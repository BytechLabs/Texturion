import type { Locale } from "@loonext/shared";

interface OnCallNoticeCopy {
  nowTitle: string;
  until(end: string): string;
  plannedTitle: string;
  /** A shift that hadn't started. */
  removedTitle: string;
  fromTo(start: string, end: string): string;
  /** A shift that was going on. */
  endedTitle: string;
  endedBody: string;
}

export const ON_CALL_NOTICE_COPY: Record<Locale, OnCallNoticeCopy> = {
  en: {
    nowTitle: "You're on call now",
    until: (end) => `Until ${end}`,
    plannedTitle: "You'll be on call",
    removedTitle: "Your on-call shift was removed",
    fromTo: (start, end) => `${start} to ${end}`,
    endedTitle: "You're no longer on call",
    endedBody: "Your shift was ended early.",
  },
  "fr-CA": {
    nowTitle: "Vous êtes maintenant de garde",
    until: (end) => `Jusqu'au ${end}`,
    plannedTitle: "Vous serez de garde",
    removedTitle: "Votre quart de garde a été retiré",
    fromTo: (start, end) => `Du ${start} au ${end}`,
    endedTitle: "Vous n'êtes plus de garde",
    endedBody: "Votre quart a pris fin plus tôt que prévu.",
  },
};
