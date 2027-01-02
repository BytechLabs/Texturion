/**
 * What each setting is called in the audit log. The name has to read after
 * "turned on", "turned off" and "changed", so it is a noun with its article.
 */
import { LOCALE_LABELS } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

type Words = Record<Locale, string>;

export interface SettingName extends Words {
  /** Words for a value picked from a list. */
  choices?: Record<string, Words>;
  /** What a number counts: "changed how long phones ring to 20 seconds". */
  unit?: { one: Words; many: Words };
  /** The value is short enough to show as it is. */
  shown?: true;
}

const SECONDS = {
  one: { en: "second", "fr-CA": "seconde" },
  many: { en: "seconds", "fr-CA": "secondes" },
};
const MINUTES = {
  one: { en: "minute", "fr-CA": "minute" },
  many: { en: "minutes", "fr-CA": "minutes" },
};
const HOURS = {
  one: { en: "hour", "fr-CA": "heure" },
  many: { en: "hours", "fr-CA": "heures" },
};
const DAYS = {
  one: { en: "day", "fr-CA": "jour" },
  many: { en: "days", "fr-CA": "jours" },
};

/** Dates saved along with a setting. Nobody chose them, so they are never named. */
export const SETTING_DATES: ReadonlySet<string> = new Set([
  "cnam_submitted_at",
  "mfa_grace_until",
  "offramp_opted_in_at",
]);

/** Marks for a notice that a save answers. The log tells the setting itself, never these. */
export const NOTICE_MARKS: ReadonlySet<string> = new Set(["emergency_reply_went_off"]);

/** Settings that hold a business's own words. The log says they changed, never what they say. */
export const WRITTEN_SETTINGS = [
  "away_message",
  "mctb_message",
  "front_desk_questions",
  "emergency_message",
  "voicemail_greeting",
  "offramp_message",
] as const;

export const SETTING_NAMES: Record<string, SettingName> = {
  name: { en: "the workspace name", "fr-CA": "le nom de l'espace de travail", shown: true },
  label: { en: "the name", "fr-CA": "le nom", shown: true },
  timezone: { en: "the time zone", "fr-CA": "le fuseau horaire", shown: true },
  country: { en: "the country", "fr-CA": "le pays", shown: true },
  requested_area_code: { en: "the area code", "fr-CA": "l'indicatif régional", shown: true },
  chosen_number_e164: { en: "the chosen number", "fr-CA": "le numéro choisi" },
  locale: {
    en: "the workspace language",
    "fr-CA": "la langue de l'espace de travail",
    choices: {
      en: { en: LOCALE_LABELS.en, "fr-CA": LOCALE_LABELS.en },
      "fr-CA": { en: LOCALE_LABELS["fr-CA"], "fr-CA": LOCALE_LABELS["fr-CA"] },
    },
  },
  signup_source: {
    en: "how the business heard about Loonext",
    "fr-CA": "la façon dont l'entreprise a connu Loonext",
  },
  mfa_required: {
    en: "two-factor for everyone",
    "fr-CA": "la double authentification pour tout le monde",
  },
  us_texting_enabled: { en: "US texting", "fr-CA": "les textos américains" },
  overage_cap_multiplier: { en: "the spending cap", "fr-CA": "le plafond de dépenses" },
  tags_locked: {
    en: "the rule that only admins create tags",
    "fr-CA": "la règle qui réserve la création d'étiquettes aux administrateurs",
  },
  push_include_content: {
    en: "message text in notifications",
    "fr-CA": "le texte des messages dans les notifications",
  },
  response_stats_per_member: {
    en: "response times by teammate",
    "fr-CA": "les délais de réponse par membre",
  },
  lead_source_id: { en: "the lead source", "fr-CA": "la source des clients" },

  // Hours and automatic replies
  business_hours: { en: "business hours", "fr-CA": "les heures d'ouverture" },
  business_hours_exceptions: { en: "closed dates", "fr-CA": "les dates de fermeture" },
  away_enabled: { en: "the away reply", "fr-CA": "la réponse d'absence" },
  away_message: { en: "the away message", "fr-CA": "le message d'absence" },
  mctb_enabled: { en: "the missed-call text-back", "fr-CA": "le texto après un appel manqué" },
  mctb_message: { en: "the missed-call message", "fr-CA": "le message d'appel manqué" },
  front_desk_enabled: { en: "the front desk", "fr-CA": "l'accueil" },
  front_desk_questions: { en: "the front desk's questions", "fr-CA": "les questions de l'accueil" },
  emergency_keyword_enabled: { en: "emergency texts", "fr-CA": "les textos d'urgence" },
  emergency_reply_enabled: {
    en: "the automatic emergency reply",
    "fr-CA": "la réponse automatique d'urgence",
  },
  emergency_keywords: { en: "the emergency words", "fr-CA": "les mots d'urgence" },
  emergency_message: { en: "the emergency reply", "fr-CA": "la réponse d'urgence" },
  lead_chase_enabled: {
    en: "reminders about unanswered customers",
    "fr-CA": "les rappels sur les clients sans réponse",
  },
  lead_chase_crew_enabled: {
    en: "telling the whole crew about unanswered customers",
    "fr-CA": "l'avis à toute l'équipe sur les clients sans réponse",
  },
  first_message_identification: {
    en: "the business name in a first text",
    "fr-CA": "le nom de l'entreprise dans un premier texto",
  },
  quiet_hours_confirm_enabled: {
    en: "asking before texting at night",
    "fr-CA": "la confirmation avant de texter la nuit",
  },
  widget_number_id: {
    en: "the number that gets website messages",
    "fr-CA": "le numéro qui reçoit les messages du site web",
  },
  widget_color: {
    en: "the website button's colour",
    "fr-CA": "la couleur du bouton du site web",
  },
  widget_side: {
    en: "the website button's side",
    "fr-CA": "le côté du bouton du site web",
  },
  offramp_message: {
    en: "the message customers get after the workspace closes",
    "fr-CA": "le message envoyé aux clients après la fermeture",
  },

  // Calls
  voicemail_greeting: { en: "the voicemail greeting", "fr-CA": "le message d'accueil" },
  voicemail_greeting_id: { en: "the voicemail greeting", "fr-CA": "le message d'accueil" },
  after_hours_greeting_id: {
    en: "the after-hours greeting",
    "fr-CA": "le message d'accueil en dehors des heures",
  },
  after_hours_calls: {
    en: "after-hours calls",
    "fr-CA": "les appels en dehors des heures",
    choices: {
      ring_everyone: { en: "ring everyone", "fr-CA": "faire sonner tout le monde" },
      on_call_only: {
        en: "ring whoever is on call",
        "fr-CA": "faire sonner la personne de garde",
      },
      voicemail: { en: "go to voicemail", "fr-CA": "envoyer à la messagerie vocale" },
    },
  },
  ring_strategy: {
    en: "how phones ring",
    "fr-CA": "la façon dont les téléphones sonnent",
    choices: {
      all: { en: "all at once", "fr-CA": "tous en même temps" },
      in_turn: { en: "one at a time", "fr-CA": "un à la fois" },
    },
  },
  ring_seconds: {
    en: "how long phones ring",
    "fr-CA": "la durée de la sonnerie",
    unit: SECONDS,
  },
  call_screening: {
    en: "call screening",
    "fr-CA": "le filtrage des appels",
    choices: {
      off: { en: "off", "fr-CA": "désactivé" },
      flag: { en: "mark likely spam", "fr-CA": "signaler le pourriel probable" },
      divert: { en: "send spam to voicemail", "fr-CA": "envoyer le pourriel à la messagerie vocale" },
    },
  },
  cnam_display_name: { en: "the caller ID name", "fr-CA": "le nom à l'afficheur", shown: true },
  caller_id_lookup: { en: "caller ID lookup", "fr-CA": "la recherche d'afficheur" },

  // Automatic texts
  hold_scheduled_on_reply: {
    en: "holding scheduled texts when a customer replies",
    "fr-CA": "la retenue des textos programmés quand un client répond",
  },
  hold_reminders_on_reply: {
    en: "holding reminders when a customer replies",
    "fr-CA": "la retenue des rappels quand un client répond",
  },
  hold_rating_ask_on_reply: {
    en: "holding the rating question when a customer replies",
    "fr-CA": "la retenue de la question de satisfaction quand un client répond",
  },
  hold_reminders_unverified_calendar: {
    en: "holding reminders until the calendar is checked",
    "fr-CA": "la retenue des rappels jusqu'à la vérification du calendrier",
  },
  rating_ask_enabled: {
    en: "the rating question after a task",
    "fr-CA": "la question de satisfaction après une tâche",
  },
  rating_ask_delay_hours: {
    en: "the wait before the rating question",
    "fr-CA": "l'attente avant la question de satisfaction",
    unit: HOURS,
  },
  rating_ask_expiry_hours: {
    en: "how long the rating question can wait",
    "fr-CA": "la durée de vie de la question de satisfaction",
    unit: HOURS,
  },
  rating_ask_cooldown_days: {
    en: "the time between rating questions",
    "fr-CA": "le délai entre deux questions de satisfaction",
    unit: DAYS,
  },
  scheduled_text_expiry_hours: {
    en: "how long a held text can wait",
    "fr-CA": "la durée de vie d'un texto retenu",
    unit: HOURS,
  },
  reminder_expiry_hours: {
    en: "how long a held reminder can wait",
    "fr-CA": "la durée de vie d'un rappel retenu",
    unit: HOURS,
  },
  auto_reply_cooldown_minutes: {
    en: "the time between automatic replies",
    "fr-CA": "le délai entre deux réponses automatiques",
    unit: MINUTES,
  },

  // Lou
  enrich_task_address: {
    en: "Lou's address pre-fill",
    "fr-CA": "le préremplissage d'adresse de Lou",
  },
  enrich_task_due: {
    en: "Lou's due-date pre-fill",
    "fr-CA": "le préremplissage d'échéance de Lou",
  },
  suggest_replies: { en: "Lou's reply drafts", "fr-CA": "les brouillons de réponse de Lou" },
  transcribe_voicemail: {
    en: "voicemail transcripts",
    "fr-CA": "la transcription des messages vocaux",
  },
  voicemail_intake: {
    en: "details taken from voicemails",
    "fr-CA": "les détails tirés des messages vocaux",
  },
  call_wrapup: { en: "dictated call wrap-ups", "fr-CA": "la dictée d'un compte rendu après un appel" },
  summarize_threads: { en: "conversation catch-ups", "fr-CA": "les résumés de conversation" },
};
