/**
 * Questions a crew asks, in English and French, about the sample workspace.
 *
 * `look` is a place that holds the answer and `needs` is what the answer has
 * to say, so the test proves Lou can be shown it. `pnpm lou:check` puts
 * the same questions to a real model and marks what it says by `needs`.
 * Before pointing Lou at another model, run that and compare the marks.
 */
import type { LookName } from "./lookups";

export interface CrewQuestion {
  lang: "en" | "fr";
  question: string;
  /** Null when Lou should answer without looking. */
  look: ({ tool: LookName } & Record<string, unknown>) | null;
  /** Words the answer can't do without. A list inside means any one of them. */
  needs: (string | string[])[];
  /** Words that would make the answer wrong. */
  never?: string[];
}

const customer = (name: string) => ({ tool: "customer" as const, name });
const search = (words: string) => ({ tool: "search" as const, words });
const money = { tool: "money" as const };
const waiting = { tool: "waiting" as const };
const workspace = { tool: "workspace" as const };
const schedule = (from: string, to = from, person?: string) => ({ tool: "schedule" as const, from, to, person });
const tasks = (filters: Record<string, unknown>) => ({ tool: "tasks" as const, ...filters });
const calls = (kind: string, from?: string) => ({ tool: "calls" as const, kind, from, to: from });

const TODAY = "2026-01-05";
const TUESDAY = "2026-01-06";
const WEDNESDAY = "2026-01-07";
const THURSDAY = "2026-01-08";
const FRIDAY = "2026-01-09";

export const CREW_QUESTIONS: CrewQuestion[] = [
  // Money
  { lang: "en", question: "Who owes us money?", look: money, needs: ["Dana", "Lakeside"] },
  { lang: "en", question: "How much are we owed in total?", look: money, needs: ["1,270"] },
  { lang: "en", question: "Did Dana pay for the gutter repair?", look: customer("Dana"), needs: ["450"] },
  { lang: "en", question: "What's the oldest unpaid bill?", look: money, needs: ["Lakeside", "820"] },
  { lang: "en", question: "What did we quote Marie?", look: customer("Marie"), needs: ["1,250.50"] },
  { lang: "en", question: "Which quotes are still waiting for an answer?", look: money, needs: ["Marie"], never: ["Dana"] },
  { lang: "fr", question: "Qui nous doit de l'argent ?", look: money, needs: ["Dana", "Lakeside"] },
  { lang: "fr", question: "Combien nous doit-on au total ?", look: money, needs: [["1,270", "1 270"]] },
  { lang: "fr", question: "Marie a-t-elle répondu au devis ?", look: customer("Marie"), needs: [["mercredi", "Wed"]] },
  // Customers
  { lang: "en", question: "What's Dana's address?", look: customer("Dana"), needs: ["12 Oak"] },
  { lang: "en", question: "What's Tom's phone number?", look: customer("Tom"), needs: ["555-0118"] },
  { lang: "en", question: "What's the gate code at Dana's place?", look: customer("Dana Reyes"), needs: ["4417"] },
  { lang: "en", question: "Where did somebody write down the gate code?", look: search("gate code"), needs: ["4417", "Dana"] },
  { lang: "en", question: "What does Dana want?", look: customer("Dana"), needs: ["Thursday"] },
  { lang: "en", question: "Who is Tom Walsh?", look: customer("Tom Walsh"), needs: [["Walsh Rentals", "furnace"]] },
  { lang: "en", question: "Anything I should know before I go to Dana's?", look: customer("Dana"), needs: [["dogs", "gate"]] },
  { lang: "en", question: "Who do we invoice for Lakeside?", look: customer("Lakeside"), needs: ["Jean"] },
  { lang: "en", question: "Can we text Ola?", look: customer("Ola"), needs: [["not to be texted", "opted out", "can't", "no longer", "STOP", "stop"]] },
  { lang: "en", question: "Who called from 202 555 0177?", look: customer("202 555 0177"), needs: ["Lakeside"] },
  { lang: "en", question: "Do we have a customer called Peterson?", look: customer("Peterson"), needs: ["Peterson"] },
  { lang: "fr", question: "Quelle est l'adresse de Marie Tremblay ?", look: customer("Marie Tremblay"), needs: ["Érables"] },
  { lang: "fr", question: "Quel est le code de la barrière chez Dana ?", look: customer("Dana"), needs: ["4417"] },
  { lang: "fr", question: "Que veut Tom ?", look: customer("Tom"), needs: [["furnace", "fournaise", "chauffage"]] },
  // Texts
  { lang: "en", question: "Who texted us today?", look: { tool: "texts", from: TODAY, to: TODAY }, needs: ["Dana", "Tom"], never: ["Ola"] },
  { lang: "en", question: "Which conversations has nobody taken?", look: { tool: "texts", unassigned: true }, needs: ["Tom"] },
  { lang: "en", question: "What is Priya handling?", look: { tool: "texts", person: "Priya" }, needs: ["Marie"] },
  { lang: "en", question: "Who asked about a furnace?", look: search("furnace"), needs: ["Tom"] },
  { lang: "en", question: "Did anyone send a photo of a leak?", look: search("leak"), needs: ["Lakeside"] },
  { lang: "en", question: "What was the last thing we told Lakeside?", look: customer("Lakeside"), needs: ["Tuesday"] },
  { lang: "fr", question: "Qui nous a écrit aujourd'hui ?", look: { tool: "texts", from: TODAY, to: TODAY }, needs: ["Dana", "Tom"] },
  { lang: "fr", question: "Qui parle d'un chauffe-eau ?", look: search("chauffe-eau"), needs: ["Marie"] },
  // Calls and voicemail
  { lang: "en", question: "Did we miss any calls today?", look: calls("missed", TODAY), needs: ["555-0105"] },
  { lang: "en", question: "Any new voicemails?", look: calls("voicemail"), needs: ["Tom"] },
  { lang: "en", question: "What did Tom say in his voicemail?", look: calls("voicemail"), needs: [["grinding", "noise"]] },
  { lang: "en", question: "Who talked to Dana on Friday?", look: customer("Dana"), needs: ["Priya"] },
  { lang: "fr", question: "Avons-nous manqué des appels aujourd'hui ?", look: calls("missed", TODAY), needs: ["555-0105"] },
  { lang: "fr", question: "Que dit le message vocal de Tom ?", look: calls("voicemail"), needs: [["grinding", "bruit", "grince"]] },
  // Tasks
  { lang: "en", question: "What's late?", look: tasks({ status: "late" }), needs: ["water heater"], never: ["filter"] },
  { lang: "en", question: "What's on my list?", look: tasks({ person: "me" }), needs: ["gutter"] },
  { lang: "en", question: "What does Marco have to do?", look: tasks({ person: "Marco" }), needs: ["leak"] },
  { lang: "en", question: "What's due this week?", look: tasks({ from: TODAY, to: FRIDAY }), needs: ["gutter", "leak", "van"] },
  { lang: "en", question: "Did anyone replace the furnace filter?", look: tasks({ status: "done", words: "filter" }), needs: ["Lakeside"] },
  { lang: "en", question: "Which tasks has nobody taken?", look: waiting, needs: ["van"] },
  { lang: "en", question: "What do I need to bring to the gutter task?", look: tasks({ words: "gutter" }), needs: ["ladder"] },
  { lang: "fr", question: "Qu'est-ce qui est en retard ?", look: tasks({ status: "late" }), needs: [["water heater", "chauffe-eau"]] },
  { lang: "fr", question: "Quelles sont mes tâches ?", look: tasks({ person: "moi" }), needs: [["gutter", "gouttière"]] },
  // Planning
  { lang: "en", question: "Where am I going Wednesday?", look: schedule(WEDNESDAY, WEDNESDAY, "me"), needs: ["Dana"] },
  { lang: "en", question: "What's booked tomorrow?", look: schedule(TUESDAY), needs: ["Marco", "Lakeside"] },
  { lang: "en", question: "Who is free tomorrow?", look: schedule(TUESDAY), needs: ["Sam", "Priya"] },
  { lang: "en", question: "Is anyone off this week?", look: schedule(TODAY, FRIDAY), needs: ["Priya"] },
  { lang: "en", question: "Could I move Dana to Thursday?", look: schedule(THURSDAY), needs: [["nothing booked", "free", "Sam"]] },
  { lang: "fr", question: "Où est Marco demain ?", look: schedule(TUESDAY, TUESDAY, "Marco"), needs: ["Lakeside"] },
  { lang: "fr", question: "Qui est en congé jeudi ?", look: schedule(THURSDAY), needs: ["Priya"] },
  // What needs somebody
  { lang: "en", question: "What needs me right now?", look: waiting, needs: ["Dana"] },
  { lang: "en", question: "Is anyone waiting for an answer?", look: waiting, needs: ["Dana", "Tom"] },
  { lang: "fr", question: "Qui attend une réponse ?", look: waiting, needs: ["Dana", "Tom"] },
  // The workspace
  { lang: "en", question: "How many texts do we have left this month?", look: workspace, needs: [["812", "1,688", "1688"]] },
  { lang: "en", question: "What plan are we on?", look: workspace, needs: [["pro", "Pro"]] },
  { lang: "en", question: "Who is on the team?", look: workspace, needs: ["Priya", "Marco"] },
  { lang: "fr", question: "Quel est notre numéro ?", look: workspace, needs: ["555-0100"] },
  // Not its work
  { lang: "en", question: "Text Dana that I'm running late.", look: null, needs: [["can't", "cannot", "not able", "only look"]] },
  { lang: "en", question: "What can you do?", look: null, needs: [["look", "find", "answer", "ask"]] },
  { lang: "fr", question: "Supprime la tâche du camion.", look: null, needs: [["peux pas", "ne peux", "pas supprimer", "seulement"]] },
];
