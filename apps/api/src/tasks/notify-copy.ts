/**
 * What a task update says on a lock screen, in the reader's language (#228).
 *
 * Shaped like `due-notice-copy.ts`: `Record<Locale, …>` over an interface, so a
 * new language will not compile until every line exists in it.
 *
 * The task title and a comment are a member's own words and pass through
 * untranslated; everything here is ours. The title line says what happened and
 * who did it, because a phone on a bedside table shows one line.
 */
import type { Locale } from "@loonext/shared";

interface TaskNotifyCopy {
  /** Ours, for a task whose title trims to nothing. */
  taskFallback: string;
  /** Stands in for the member's words when the workspace keeps content off screens (#430). */
  withheldBody: string;
  unassignedTitle(actor: string): string;
  dueChangedTitle(actor: string): string;
  completedTitle(actor: string): string;
  reopenedTitle(actor: string): string;
  commentTitle(actor: string): string;
  mentionedTitle(actor: string): string;
  /** `more` counts the bookings after the first. */
  bookedTitle(when: string, more: number): string;
  notBookedTitle: string;
  /** Bookings on several tasks changed at once. */
  scheduleChangedTitle: string;
  /** Somebody's days off. Null is the reader. */
  offTitle(name: string | null, days: string): string;
  /** How many visits they still have on those days. */
  offBody(visits: number): string;
  workingAgainTitle(name: string | null, days: string): string;
  openPlannerBody: string;
  daysThrough(first: string, last: string): string;
  /** Overdue alert title when the task title is withheld. */
  overdueWithheldTitle: string;
}

const EN: TaskNotifyCopy = {
  taskFallback: "A task",
  withheldBody: "Open the app to see it",
  unassignedTitle: (actor) => `${actor} took you off a task`,
  dueChangedTitle: (actor) => `${actor} changed a task's time`,
  completedTitle: (actor) => `${actor} finished a task`,
  reopenedTitle: (actor) => `${actor} reopened a task`,
  commentTitle: (actor) => `${actor} commented on a task`,
  mentionedTitle: (actor) => `${actor} mentioned you on a task`,
  bookedTitle: (when, more) => `You're booked ${when}${more > 0 ? ` and ${more} more ${more === 1 ? "time" : "times"}` : ""}`,
  notBookedTitle: "You're no longer booked",
  scheduleChangedTitle: "Your schedule changed",
  offTitle: (name, days) => `${name ? `${name} is` : "You're"} off ${days}`,
  offBody: (visits) => {
    if (visits === 0) return "Nothing is booked then";
    return visits === 1 ? "1 visit is still booked then" : `${visits} visits are still booked then`;
  },
  workingAgainTitle: (name, days) => `${name ? `${name} is` : "You're"} no longer off ${days}`,
  openPlannerBody: "Open the Planner to see the week",
  daysThrough: (first, last) => `${first} to ${last}`,
  overdueWithheldTitle: "A task is overdue",
};

const FR_CA: TaskNotifyCopy = {
  taskFallback: "Une tâche",
  withheldBody: "Ouvrez l'application pour la voir",
  unassignedTitle: (actor) => `${actor} vous a retiré d'une tâche`,
  dueChangedTitle: (actor) => `${actor} a changé l'heure d'une tâche`,
  completedTitle: (actor) => `${actor} a terminé une tâche`,
  reopenedTitle: (actor) => `${actor} a rouvert une tâche`,
  commentTitle: (actor) => `${actor} a commenté une tâche`,
  mentionedTitle: (actor) => `${actor} vous a mentionné sur une tâche`,
  bookedTitle: (when, more) => `Vous êtes à l'horaire ${when}${more > 0 ? ` et ${more} autre${more === 1 ? "" : "s"} fois` : ""}`,
  notBookedTitle: "Vous n'êtes plus à l'horaire",
  scheduleChangedTitle: "Votre horaire a changé",
  offTitle: (name, days) => `${name ? `${name} est` : "Vous êtes"} en congé ${days}`,
  offBody: (visits) => {
    if (visits === 0) return "Rien n'est prévu à ce moment";
    return visits === 1 ? "1 visite est encore prévue" : `${visits} visites sont encore prévues`;
  },
  workingAgainTitle: (name, days) => `${name ? `${name} n'est` : "Vous n'êtes"} plus en congé ${days}`,
  openPlannerBody: "Ouvrez le planificateur pour voir la semaine",
  daysThrough: (first, last) => `${first} au ${last}`,
  overdueWithheldTitle: "Une tâche est en retard",
};

export const TASK_NOTIFY_COPY: Record<Locale, TaskNotifyCopy> = {
  en: EN,
  "fr-CA": FR_CA,
};
