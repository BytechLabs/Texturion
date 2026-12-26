import type { Locale } from "@loonext/shared";

interface VisitNoticeCopy {
  startsAt(time: string): string;
  /** Under the title of a task whose visit is over. */
  isItDone: string;
  /** Both stand in for a title the workspace keeps off lock screens. */
  startingWithheldTitle: string;
  overWithheldTitle: string;
}

export const VISIT_NOTICE_COPY: Record<Locale, VisitNoticeCopy> = {
  en: {
    startsAt: (time) => `Starts at ${time}`,
    isItDone: "The visit is over. Mark it done, or book it again.",
    startingWithheldTitle: "Your next visit starts soon",
    overWithheldTitle: "Is this task done?",
  },
  "fr-CA": {
    startsAt: (time) => `Commence à ${time}`,
    isItDone: "La visite est terminée. Marquez la tâche comme faite ou planifiez-la de nouveau.",
    startingWithheldTitle: "Votre prochaine visite commence bientôt",
    overWithheldTitle: "Cette tâche est-elle faite?",
  },
};
