/**
 * One plain sentence for each row of the audit log.
 *
 * Written here rather than in the clients so the website, both phone apps and
 * the CSV say the same thing, and so an action cannot be added without words:
 * `AUDIT_LINES` is keyed by `AuditAction`.
 */
import { formatMoney, formatNanpNumber } from "@loonext/shared";
import type { BillingCurrency, Locale } from "@loonext/shared";

import type { AuditAction } from "./log";
import { SETTING_DATES, SETTING_NAMES } from "./setting-names";

/** What the audit log can be filtered by. */
export const AUDIT_KINDS = [
  "team",
  "customers",
  "deletions",
  "numbers",
  "settings",
  "billing",
] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

type Details = Record<string, unknown>;

export interface AuditSentenceRow {
  actor_user_id: string | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  /** Who or what the row is about, or null when that is gone. */
  target_name?: string | null;
  before: Details | null;
  after: Details | null;
}

export interface AuditReader {
  locale: Locale;
  timeZone: string;
}

/** What a sentence is built from, already in the reader's language. */
interface Subject {
  who: string;
  /** The person or thing the row is about, or "a customer" when that is gone. */
  name: string;
  /** `name` in quotes, for titles somebody typed. */
  title: string;
  before: Details;
  after: Details;
  reader: AuditReader;
}

type Line = (subject: Subject) => string;

interface AuditLine {
  kind: AuditKind;
  en: Line;
  fr: Line;
}

const COMPANY_NAME = "Loonext";
const PLAN_NAMES: Record<string, string> = { starter: "Starter", pro: "Pro" };

const NOUNS: Record<string, [string, string]> = {
  member: ["a teammate", "un membre de l'équipe"],
  // Ownership rows are recorded against the workspace and are about a teammate.
  company: ["a teammate", "un membre de l'équipe"],
  calendar_connection: ["a teammate", "un membre de l'équipe"],
  invite: ["someone", "quelqu'un"],
  phone_number: ["a number", "un numéro"],
  port: ["a number", "un numéro"],
  text_enablement: ["a number", "un numéro"],
  blocked_sender: ["a number", "un numéro"],
  task: ["a task", "une tâche"],
};
const CUSTOMER_NOUN: [string, string] = ["a customer", "un client"];

const ROLE_NAMES: Record<string, [string, string]> = {
  owner: ["Owner", "Propriétaire"],
  admin: ["Admin", "Administrateur"],
  member: ["Member", "Membre"],
  read_only: ["View only", "Lecture seule"],
  bookkeeper: ["Bookkeeper", "Comptable"],
};

/** What an emailed code was asked for. */
const CODE_PURPOSES: Record<string, [string, string]> = {
  offer: ["hand over ownership", "céder la propriété"],
  claim: ["take over ownership", "reprendre la propriété"],
  accept: ["accept ownership", "accepter la propriété"],
  close_workspace: ["close the workspace", "fermer l'espace de travail"],
  release_number: ["release a number", "libérer un numéro"],
  delete_records: ["delete records", "supprimer des éléments"],
  make_admin: ["make somebody an admin", "nommer un administrateur"],
  change_second_step: ["change how they sign in", "modifier leur connexion"],
  name_backup: ["change the backup owner", "changer le propriétaire de relève"],
  export_data: ["export data", "exporter des données"],
  open_payments: ["open payment details", "ouvrir les informations de paiement"],
  connect_app: ["connect an app", "connecter une application"],
  relax_mfa: ["stop requiring two-factor", "ne plus exiger la double authentification"],
};
const OTHER_PURPOSE: [string, string] = ["confirm a change", "confirmer un changement"];

const MODULE_NAMES: Record<string, [string, string]> = {
  regions_ca: ["Canada numbers", "Numéros canadiens"],
  voice: ["Calling", "Appels"],
};

function pick(pair: [string, string], locale: Locale): string {
  return locale === "en" ? pair[0] : pair[1];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function phone(value: unknown): string | null {
  const number = text(value);
  return number === null ? null : formatNanpNumber(number);
}

function count(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function capitalized(sentence: string): string {
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

function quoted(value: string, locale: Locale): string {
  return locale === "en" ? `"${value}"` : `« ${value} »`;
}

/** "de Maria", "d'Alice", "d'un client". */
function de(name: string): string {
  return /^[aeiouyàâéèêëîïôöùûü]/i.test(name) ? `d'${name}` : `de ${name}`;
}

/** "a, b and c". */
function listed(items: string[], locale: Locale): string {
  if (items.length < 2) return items.join("");
  const and = locale === "en" ? "and" : "et";
  return `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`;
}

/** "1 customer", "12 customers", "12 000 clients". */
function counted(n: number, one: string, many: string, locale: Locale): string {
  // French counts zero as singular, English as plural.
  const singular = locale === "en" ? n === 1 : n < 2;
  return `${n.toLocaleString(locale === "en" ? "en-CA" : locale)} ${singular ? one : many}`;
}

function day(value: unknown, { locale, timeZone }: AuditReader): string | null {
  // Stripe sends seconds, everything else an ISO time.
  const at = typeof value === "number" ? new Date(value * 1000) : new Date(text(value) ?? "");
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : locale, {
    dateStyle: "medium",
    timeZone,
  }).format(at);
}

function role(value: unknown, locale: Locale): string {
  const names = ROLE_NAMES[text(value) ?? ""];
  return names ? pick(names, locale) : (locale === "en" ? "another role" : "un autre rôle");
}

function plan(value: unknown, locale: Locale): string {
  const name = PLAN_NAMES[text(value) ?? ""];
  if (locale === "en") return name ? `the ${name} plan` : "another plan";
  return name ? `le forfait ${name}` : "un autre forfait";
}

function addOn({ after, reader: { locale } }: Subject): string {
  const names = MODULE_NAMES[text(after.module) ?? ""];
  if (!names) return locale === "en" ? "an add-on" : "un module complémentaire";
  const name = pick(names, locale);
  return locale === "en" ? `the ${name} add-on` : `le module complémentaire ${name}`;
}

/** The host only: the rest of the address can hold a key. */
function webhookHost({ before, after, reader }: Subject): string {
  const url = text(after.url) ?? text(before.url);
  if (url === null) return reader.locale === "en" ? "an address" : "une adresse";
  return url.replace(/^https?:\/\//, "").split("/")[0];
}

function money({ after, reader }: Subject): string {
  const currency: BillingCurrency = after.currency === "cad" ? "cad" : "usd";
  return formatMoney(count(after.amount_cents), currency, currency, reader.locale);
}

/** "limited to owners and admins", with the note-only level when it applies. */
function accessEn({ who, name, after }: Subject): string {
  if (after.access === "everyone") return `${who} opened ${name} to everyone`;
  const people = after.access === "role"
    ? (after.role === "admin" ? "owners and admins" : "owners, admins and members")
    : counted(count(after.people), "person", "people", "en");
  return `${who} limited ${name} to ${people}${after.level === "note" ? ", notes only" : ""}`;
}

function accessFr({ who, name, after }: Subject): string {
  if (after.access === "everyone") return `${who} a ouvert ${name} à tout le monde`;
  const people = after.access === "role"
    ? (after.role === "admin"
      ? "aux propriétaires et administrateurs"
      : "aux propriétaires, administrateurs et membres")
    : `à ${counted(count(after.people), "personne", "personnes", "fr-CA")}`;
  return `${who} a limité ${name} ${people}${after.level === "note" ? ", notes seulement" : ""}`;
}

/** The new value in words, or null when it is too long or means nothing to a reader. */
function settingValue(key: string, value: unknown, locale: Locale): string | null {
  const setting = SETTING_NAMES[key];
  if (typeof value === "number" && setting.unit) {
    return counted(value, setting.unit.one[locale], setting.unit.many[locale], locale);
  }
  const shown = text(value);
  if (shown === null) return null;
  return setting.choices?.[shown]?.[locale] ?? (setting.shown ? shown : null);
}

/** "turned off the away reply and changed the time zone to America/Toronto". */
function settingsChanged(after: Details, locale: Locale): string {
  const on = new Set<string>();
  const off = new Set<string>();
  const removed = new Set<string>();
  const changed = new Set<string>();
  for (const [key, value] of Object.entries(after)) {
    const name = SETTING_NAMES[key]?.[locale];
    if (!name || SETTING_DATES.has(key)) continue;
    if (value === true) on.add(name);
    else if (value === false) off.add(name);
    else if (value === "cleared") removed.add(name);
    else {
      const to = settingValue(key, value, locale);
      changed.add(to === null ? name : (locale === "en" ? `${name} to ${to}` : `${name} : ${to}`));
    }
  }
  const parts = [
    { verb: { en: "turned on", "fr-CA": "a activé" }, names: on },
    { verb: { en: "turned off", "fr-CA": "a désactivé" }, names: off },
    { verb: { en: "removed", "fr-CA": "a retiré" }, names: removed },
    { verb: { en: "changed", "fr-CA": "a modifié" }, names: changed },
  ]
    .filter(({ names }) => names.size > 0)
    .map(({ verb, names }) => `${verb[locale]} ${listed([...names], locale)}`);
  if (parts.length === 0) return locale === "en" ? "changed settings" : "a modifié des paramètres";
  return listed(parts, locale);
}

/** One line per status the database can record, and a general one for a status added later. */
function byStatus(lines: Record<string, Line>, other: Line): Line {
  return (subject) => (lines[text(subject.after.status) ?? ""] ?? other)(subject);
}

const RECORDS_EN: Record<string, (name: string) => string> = {
  message: (name) => `a message with ${name}`,
  conversation: (name) => `the conversation with ${name}`,
  call: (name) => `a call with ${name}`,
  voicemail: (name) => `a voicemail from ${name}`,
  file: () => "a file",
};
const RECORDS_FR: Record<string, (name: string) => string> = {
  message: (name) => `un message avec ${name}`,
  conversation: (name) => `la conversation avec ${name}`,
  call: (name) => `un appel avec ${name}`,
  voicemail: (name) => `un message vocal ${de(name)}`,
  file: () => "un fichier",
};

/** "the conversation with Maria", or "a customer" for the customer's own record. */
function record(targetType: string, name: string, locale: Locale): string {
  const words = locale === "en" ? RECORDS_EN : RECORDS_FR;
  return words[targetType]?.(name) ?? name;
}

const AUDIT_LINES: Record<AuditAction, AuditLine> = {
  "member.invited": {
    kind: "team",
    en: ({ who, name, after }) => `${who} invited ${name} as ${role(after.role, "en")}`,
    fr: ({ who, name, after }) => `${who} a invité ${name} (${role(after.role, "fr-CA")})`,
  },
  "member.invite_resent": {
    kind: "team",
    en: ({ who, name }) => `${who} sent ${name} the invite again`,
    fr: ({ who, name }) => `${who} a renvoyé l'invitation à ${name}`,
  },
  "member.invite_link_made": {
    kind: "team",
    en: ({ who, name, after }) => `${who} made an invite link for ${name} as ${role(after.role, "en")}`,
    fr: ({ who, name, after }) => `${who} a créé un lien d'invitation pour ${name} (${role(after.role, "fr-CA")})`,
  },
  "member.invite_role_changed": {
    kind: "team",
    en: ({ who, name, after }) => `${who} changed the invite to ${name}, now ${role(after.role, "en")}`,
    fr: ({ who, name, after }) => `${who} a changé l'invitation de ${name} (${role(after.role, "fr-CA")})`,
  },
  "member.invite_numbers_changed": {
    kind: "team",
    en: ({ who, name }) => `${who} changed which numbers ${name} will use`,
    fr: ({ who, name }) => `${who} a changé les numéros que ${name} utilisera`,
  },
  "member.number_changed": {
    kind: "team",
    en: ({ who, name, after }) => {
      const number = phone(after.number) ?? "a number";
      if (after.level === "none") return `${who} hid ${number} from ${name}`;
      return `${who} let ${name} use ${number}${after.level === "note" ? ", notes only" : ""}`;
    },
    fr: ({ who, name, after }) => {
      const number = phone(after.number) ?? "un numéro";
      if (after.level === "none") return `${who} a caché ${number} à ${name}`;
      return `${who} a permis à ${name} d’utiliser ${number}${after.level === "note" ? ", notes seulement" : ""}`;
    },
  },
  "member.invite_revoked": {
    kind: "team",
    en: ({ who, name }) => `${who} cancelled the invite to ${name}`,
    fr: ({ who, name }) => `${who} a annulé l'invitation de ${name}`,
  },
  "member.joined": {
    kind: "team",
    en: ({ who, after }) => `${who} joined as ${role(after.role, "en")}`,
    fr: ({ who, after }) => `${who} a rejoint l'équipe (${role(after.role, "fr-CA")})`,
  },
  "member.role_changed": {
    kind: "team",
    en: ({ who, name, before, after }) =>
      `${who} changed ${name} from ${role(before.role, "en")} to ${role(after.role, "en")}`,
    fr: ({ who, name, before, after }) =>
      `${who} a changé le rôle ${de(name)} : ${role(after.role, "fr-CA")} (avant : ${role(before.role, "fr-CA")})`,
  },
  "member.self_downgraded": {
    kind: "team",
    en: ({ who, before, after }) =>
      `${who} changed their own role from ${role(before.role, "en")} to ${role(after.role, "en")}`,
    fr: ({ who, before, after }) =>
      `${who} a changé son propre rôle : ${role(after.role, "fr-CA")} (avant : ${role(before.role, "fr-CA")})`,
  },
  "member.deactivated": {
    kind: "team",
    en: ({ who, name, after }) =>
      after.reason === "account_deleted"
        ? `${who} deleted their account`
        : `${who} removed ${name} from the workspace`,
    fr: ({ who, name, after }) =>
      after.reason === "account_deleted"
        ? `${who} a supprimé son compte`
        : `${who} a retiré ${name} de l'espace de travail`,
  },
  "member.left": {
    kind: "team",
    en: ({ who }) => `${who} left the workspace`,
    fr: ({ who }) => `${who} a quitté l'espace de travail`,
  },
  "member.reactivated": {
    kind: "team",
    en: ({ who, name }) => `${who} added ${name} back to the workspace`,
    fr: ({ who, name }) => `${who} a réintégré ${name}`,
  },
  "member.sessions_revoked": {
    kind: "team",
    en: ({ who, name }) => `${who} signed ${name} out on every device`,
    fr: ({ who, name }) => `${who} a déconnecté ${name} sur tous les appareils`,
  },
  "call.unregistered_placed": {
    kind: "team",
    en: ({ who, after }) =>
      `${who} placed a call to ${phone(after.to) ?? "a phone"} from outside Loonext, and it was ended`,
    fr: ({ who, after }) =>
      `${who} a passé un appel au ${phone(after.to) ?? "téléphone"} hors de Loonext, et nous y avons mis fin`,
  },
  "ownership.backup_named": {
    kind: "team",
    en: ({ who, name, after }) =>
      after.backup_member_id === null
        ? `${who} removed the backup owner`
        : `${who} made ${name} the backup owner`,
    fr: ({ who, name, after }) =>
      after.backup_member_id === null
        ? `${who} a retiré le propriétaire de relève`
        : `${who} a nommé ${name} propriétaire de relève`,
  },
  "ownership.code_requested": {
    kind: "team",
    en: ({ who, after }) =>
      `${who} asked for a code to ${(CODE_PURPOSES[text(after.for) ?? ""] ?? OTHER_PURPOSE)[0]}`,
    fr: ({ who, after }) =>
      `${who} a demandé un code pour ${(CODE_PURPOSES[text(after.for) ?? ""] ?? OTHER_PURPOSE)[1]}`,
  },
  "ownership.offered": {
    kind: "team",
    en: ({ who, name }) => `${who} offered ownership to ${name}`,
    fr: ({ who, name }) => `${who} a proposé la propriété à ${name}`,
  },
  "ownership.claim_started": {
    kind: "team",
    en: ({ who }) => `${who} asked to take over ownership`,
    fr: ({ who }) => `${who} a demandé à reprendre la propriété`,
  },
  "ownership.transferred": {
    kind: "team",
    en: ({ name }) => `${name} became the owner`,
    fr: ({ name }) => `${name} est maintenant propriétaire`,
  },
  "ownership.canceled": {
    kind: "team",
    en: ({ who, after }) =>
      after.declined === true ? `${who} declined ownership` : `${who} cancelled the change of owner`,
    fr: ({ who, after }) =>
      after.declined === true
        ? `${who} a refusé la propriété`
        : `${who} a annulé le changement de propriétaire`,
  },

  "contacts.imported": {
    kind: "customers",
    en: ({ who, after }) => {
      if (after.outcome === "failed") {
        return `${who} tried to import ${counted(count(after.attempted), "customer", "customers", "en")}, but it stopped partway`;
      }
      const added = count(after.imported ?? after.count);
      const updated = count(after.updated);
      if (added === 0 && updated > 0) {
        return `${who} updated ${counted(updated, "customer", "customers", "en")} from a file`;
      }
      const also = updated > 0 ? ` and updated ${updated.toLocaleString("en-CA")}` : "";
      return `${who} imported ${counted(added, "customer", "customers", "en")}${also}`;
    },
    fr: ({ who, after }) => {
      if (after.outcome === "failed") {
        return `${who} a tenté d'importer ${counted(count(after.attempted), "client", "clients", "fr-CA")}, mais l'importation s'est arrêtée en cours de route`;
      }
      const added = count(after.imported ?? after.count);
      const updated = count(after.updated);
      if (added === 0 && updated > 0) {
        return `${who} a mis à jour ${counted(updated, "client", "clients", "fr-CA")} à partir d'un fichier`;
      }
      const also = updated > 0 ? ` et en a mis à jour ${updated.toLocaleString("fr-CA")}` : "";
      return `${who} a importé ${counted(added, "client", "clients", "fr-CA")}${also}`;
    },
  },
  "contact.merged": {
    kind: "customers",
    en: ({ who, name, after }) =>
      `${who} merged ${phone(after.from_phone) ?? "another customer"} into ${name}`,
    fr: ({ who, name, after }) =>
      `${who} a fusionné ${phone(after.from_phone) ?? "un autre client"} avec ${name}`,
  },
  "contact.unmerged": {
    kind: "customers",
    en: ({ who, name }) => `${who} undid the merge of ${name}`,
    fr: ({ who, name }) => `${who} a annulé la fusion ${de(name)}`,
  },
  "opt_out.recorded": {
    kind: "customers",
    en: ({ who, name, after }) => {
      if (after.source === "stop_keyword") return `${name} texted STOP`;
      if (after.source === "carrier") return `${name} opted out through their carrier`;
      return `${who} marked ${name} as opted out`;
    },
    fr: ({ who, name, after }) => {
      if (after.source === "stop_keyword") return `${name} a envoyé STOP`;
      if (after.source === "carrier") return `Le fournisseur ${de(name)} a signalé un désabonnement`;
      return `${who} a marqué ${name} comme désabonné`;
    },
  },
  "opt_out.revoked": {
    kind: "customers",
    en: ({ who, name, after }) =>
      after.source === "start_keyword"
        ? `${name} texted START to get texts again`
        : `${who} allowed texts to ${name} again`,
    fr: ({ who, name, after }) =>
      after.source === "start_keyword"
        ? `${name} a envoyé START pour recevoir des textos à nouveau`
        : `${who} a permis à nouveau les textos à ${name}`,
  },
  "opt_out.language_detected": {
    kind: "customers",
    en: ({ name }) => `${name} may have asked not to be texted`,
    fr: ({ name }) => `${name} a peut-être demandé de ne plus recevoir de textos`,
  },
  "opt_out.hint_dismissed": {
    kind: "customers",
    en: ({ who, name }) => `${who} said ${name} did not ask to stop texts`,
    fr: ({ who, name }) => `${who} a indiqué que ${name} n'a pas demandé l'arrêt des textos`,
  },
  "spam.suspected": {
    kind: "customers",
    en: ({ name }) => `a text from ${name} looked like spam`,
    fr: ({ name }) => `un texto ${de(name)} ressemblait à un pourriel`,
  },
  "spam.cleared": {
    kind: "customers",
    en: ({ who, name }) => `${who} marked ${name} as not spam`,
    fr: ({ who, name }) => `${who} a indiqué que ${name} n'est pas un pourriel`,
  },
  "spam.blocked_sender_arrived": {
    kind: "customers",
    en: ({ name }) => `${name} texted while blocked`,
    fr: ({ name }) => `${name} a envoyé un texto malgré le blocage`,
  },
  "spam.blocked_caller_arrived": {
    kind: "customers",
    en: ({ name }) => `${name} called while blocked`,
    fr: ({ name }) => `${name} a appelé malgré le blocage`,
  },
  "spam.sender_blocked": {
    kind: "customers",
    en: ({ who, name }) => `${who} blocked ${name}`,
    fr: ({ who, name }) => `${who} a bloqué ${name}`,
  },
  "spam.sender_unblocked": {
    kind: "customers",
    en: ({ who, name }) => `${who} unblocked ${name}`,
    fr: ({ who, name }) => `${who} a débloqué ${name}`,
  },
  "job_photos.shared": {
    kind: "customers",
    en: ({ who, title }) => `${who} shared the photos of ${title} with the customer`,
    fr: ({ who, title }) => `${who} a partagé les photos ${de(title)} avec le client`,
  },
  "job_photos.share_revoked": {
    kind: "customers",
    en: ({ who, title }) => `${who} turned off the photo link for ${title}`,
    fr: ({ who, title }) => `${who} a désactivé le lien vers les photos ${de(title)}`,
  },
  "quote.status_changed": {
    kind: "customers",
    en: byStatus(
      {
        sent: ({ name }) => `the quote for ${name} was sent`,
        viewed: ({ name }) => `${name} opened the quote`,
        accepted: ({ name }) => `${name} said yes to the quote`,
        declined: ({ name }) => `${name} said no to the quote`,
        withdrawn: ({ name }) => `the quote for ${name} was withdrawn`,
        expired: ({ name }) => `the quote for ${name} expired`,
      },
      ({ name }) => `the quote for ${name} was changed`,
    ),
    fr: byStatus(
      {
        sent: ({ name }) => `la soumission pour ${name} a été envoyée`,
        viewed: ({ name }) => `${name} a ouvert la soumission`,
        accepted: ({ name }) => `${name} a dit oui à la soumission`,
        declined: ({ name }) => `${name} a dit non à la soumission`,
        withdrawn: ({ name }) => `la soumission pour ${name} a été retirée`,
        expired: ({ name }) => `la soumission pour ${name} a expiré`,
      },
      ({ name }) => `la soumission pour ${name} a été modifiée`,
    ),
  },
  "attachment.quarantined": {
    kind: "customers",
    en: ({ who }) => `${who} reported a file, which locked it`,
    fr: ({ who }) => `${who} a signalé un fichier, ce qui l'a verrouillé`,
  },
  "attachment.released": {
    kind: "customers",
    en: ({ who }) => `${who} unlocked a reported file`,
    fr: ({ who }) => `${who} a déverrouillé un fichier signalé`,
  },

  "record.deleted": {
    kind: "deletions",
    en: ({ who, name }) => `${who} moved ${name} to the Trash`,
    fr: ({ who, name }) => `${who} a mis ${name} à la corbeille`,
  },
  "record.restored": {
    kind: "deletions",
    en: ({ who, name }) => `${who} restored ${name} from the Trash`,
    fr: ({ who, name }) => `${who} a restauré ${name} depuis la corbeille`,
  },
  "record.purged": {
    kind: "deletions",
    en: ({ who, name, after }) =>
      after.by === "trash_expiry"
        ? `${who} erased ${name} after 30 days in the Trash`
        : `${who} erased ${name} for good`,
    fr: ({ who, name, after }) =>
      after.by === "trash_expiry"
        ? `${who} a effacé ${name} après 30 jours dans la corbeille`
        : `${who} a effacé ${name} définitivement`,
  },
  "contact.erased": {
    kind: "deletions",
    en: ({ who }) => `${who} erased everything about a customer`,
    fr: ({ who }) => `${who} a effacé toutes les données d'un client`,
  },
  "contacts.bulk_deleted": {
    kind: "deletions",
    en: ({ who, after }) =>
      `${who} deleted ${counted(count(after.count), "customer", "customers", "en")}`,
    fr: ({ who, after }) =>
      `${who} a supprimé ${counted(count(after.count), "client", "clients", "fr-CA")}`,
  },
  "contacts.exported": {
    kind: "deletions",
    en: ({ who, name, after }) => {
      if (after.scope === "workspace") return `${who} exported all the workspace's data`;
      if (after.scope === "conversation_history") return `${who} exported the texts and calls with ${name}`;
      const [one, many] = after.scope === "tasks" ? ["task", "tasks"] : ["customer", "customers"];
      return `${who} exported ${counted(count(after.count), one, many, "en")}`;
    },
    fr: ({ who, name, after }) => {
      if (after.scope === "workspace") {
        return `${who} a exporté toutes les données de l'espace de travail`;
      }
      if (after.scope === "conversation_history") {
        return `${who} a exporté les textos et les appels avec ${name}`;
      }
      const [one, many] = after.scope === "tasks" ? ["tâche", "tâches"] : ["client", "clients"];
      return `${who} a exporté ${counted(count(after.count), one, many, "fr-CA")}`;
    },
  },
  "usage.exported": {
    kind: "deletions",
    en: ({ who }) => `${who} exported usage`,
    fr: ({ who }) => `${who} a exporté l'utilisation`,
  },
  "data_export.status_changed": {
    kind: "deletions",
    en: byStatus(
      {
        ready: () => "an export is ready to download",
        failed: () => "an export failed",
      },
      () => "an export is being prepared",
    ),
    fr: byStatus(
      {
        ready: () => "une exportation est prête à télécharger",
        failed: () => "une exportation a échoué",
      },
      () => "une exportation est en préparation",
    ),
  },

  "number_access.changed": { kind: "numbers", en: accessEn, fr: accessFr },
  "number.identity_changed": {
    kind: "numbers",
    en: ({ who, name, after }) => `${who} ${settingsChanged(after, "en")} for ${name}`,
    fr: ({ who, name, after }) => `${who} ${settingsChanged(after, "fr-CA")} pour ${name}`,
  },
  "number.status_changed": {
    kind: "numbers",
    en: byStatus(
      {
        provisioning: ({ name }) => `${name} is being set up`,
        active: ({ name }) => `${name} is active`,
        suspended: ({ name }) => `${name} was paused`,
        released: ({ name }) => `${name} was released`,
        provision_failed: ({ name }) => `${name} couldn't be set up`,
        ported_out: ({ name }) => `${name} moved to another carrier`,
      },
      ({ name }) => `${name} changed`,
    ),
    fr: byStatus(
      {
        provisioning: ({ name }) => `${name} est en cours de configuration`,
        active: ({ name }) => `${name} est actif`,
        suspended: ({ name }) => `${name} a été suspendu`,
        released: ({ name }) => `${name} a été libéré`,
        provision_failed: ({ name }) => `${name} n'a pas pu être configuré`,
        ported_out: ({ name }) => `${name} est passé chez un autre fournisseur`,
      },
      ({ name }) => `${name} a changé`,
    ),
  },
  "port.status_changed": {
    kind: "numbers",
    en: byStatus(
      {
        exception: ({ name }) => `the transfer of ${name} needs a correction`,
        "foc-date-confirmed": ({ name }) => `the transfer of ${name} has a date`,
        ported: ({ name }) => `${name} was transferred to ${COMPANY_NAME}`,
        "cancel-pending": ({ name }) => `the transfer of ${name} is being cancelled`,
        cancelled: ({ name }) => `the transfer of ${name} was cancelled`,
      },
      ({ name }) => `the transfer of ${name} moved forward`,
    ),
    fr: byStatus(
      {
        exception: ({ name }) => `le transfert ${de(name)} demande une correction`,
        "foc-date-confirmed": ({ name }) => `le transfert ${de(name)} a une date`,
        ported: ({ name }) => `${name} a été transféré chez ${COMPANY_NAME}`,
        "cancel-pending": ({ name }) => `le transfert ${de(name)} est en cours d'annulation`,
        cancelled: ({ name }) => `le transfert ${de(name)} a été annulé`,
      },
      ({ name }) => `le transfert ${de(name)} a avancé`,
    ),
  },
  "number.port_out.pending": {
    kind: "numbers",
    en: ({ name }) => `another carrier asked to take ${name}`,
    fr: ({ name }) => `un autre fournisseur a demandé à reprendre ${name}`,
  },
  "number.port_out.authorized": {
    kind: "numbers",
    en: ({ name }) => `the move of ${name} to another carrier was approved`,
    fr: ({ name }) => `le départ ${de(name)} vers un autre fournisseur a été approuvé`,
  },
  "number.port_out.ported": {
    kind: "numbers",
    en: ({ name }) => `${name} moved to another carrier`,
    fr: ({ name }) => `${name} est passé chez un autre fournisseur`,
  },
  "number.port_out.rejected": {
    kind: "numbers",
    en: ({ name }) => `the move of ${name} to another carrier was refused`,
    fr: ({ name }) => `le départ ${de(name)} vers un autre fournisseur a été refusé`,
  },
  "number.port_out.rejected-pending": {
    kind: "numbers",
    en: ({ name }) => `the move of ${name} to another carrier is being refused`,
    fr: ({ name }) => `le départ ${de(name)} vers un autre fournisseur est en voie d'être refusé`,
  },
  "number.port_out.canceled": {
    kind: "numbers",
    en: ({ name }) => `the move of ${name} to another carrier was cancelled`,
    fr: ({ name }) => `le départ ${de(name)} vers un autre fournisseur a été annulé`,
  },
  "registration.status_changed": {
    kind: "numbers",
    en: byStatus(
      {
        submitted: () => "the US texting registration was sent",
        pending: () => "the US texting registration is being reviewed",
        approved: () => "the US texting registration was approved",
        rejected: () => "the US texting registration was rejected",
        suspended: () => "the US texting registration was suspended",
      },
      () => "the US texting registration changed",
    ),
    fr: byStatus(
      {
        submitted: () => "l'inscription pour les textos américains a été envoyée",
        pending: () => "l'inscription pour les textos américains est en cours d'examen",
        approved: () => "l'inscription pour les textos américains a été approuvée",
        rejected: () => "l'inscription pour les textos américains a été refusée",
        suspended: () => "l'inscription pour les textos américains a été suspendue",
      },
      () => "l'inscription pour les textos américains a changé",
    ),
  },
  "registration.reset": {
    kind: "numbers",
    en: ({ who }) => `${who} restarted the US texting registration`,
    fr: ({ who }) => `${who} a recommencé l'inscription pour les textos américains`,
  },
  "text_enablement.status_changed": {
    kind: "numbers",
    en: byStatus(
      {
        "action-required": ({ name }) => `turning on texting for ${name} needs an answer`,
        completed: ({ name }) => `texting is on for ${name}`,
        failed: ({ name }) => `texting couldn't be turned on for ${name}`,
        cancelled: ({ name }) => `turning on texting for ${name} was cancelled`,
      },
      ({ name }) => `texting is being turned on for ${name}`,
    ),
    fr: byStatus(
      {
        "action-required": ({ name }) => `l'activation des textos pour ${name} demande une réponse`,
        completed: ({ name }) => `les textos sont activés pour ${name}`,
        failed: ({ name }) => `les textos n'ont pas pu être activés pour ${name}`,
        cancelled: ({ name }) => `l'activation des textos pour ${name} a été annulée`,
      },
      ({ name }) => `les textos sont en cours d'activation pour ${name}`,
    ),
  },
  "voicemail_greeting.recorded": {
    kind: "numbers",
    en: ({ who, title }) => `${who} recorded the greeting ${title}`,
    fr: ({ who, title }) => `${who} a enregistré le message d'accueil ${title}`,
  },
  "voicemail_greeting.deleted": {
    kind: "numbers",
    en: ({ who, title }) => `${who} deleted the greeting ${title}`,
    fr: ({ who, title }) => `${who} a supprimé le message d'accueil ${title}`,
  },
  "voicemail_greeting.capture_call": {
    kind: "numbers",
    en: ({ who, after }) =>
      `${who} asked for a call to ${phone(after.to) ?? "a phone"} to record a greeting`,
    fr: ({ who, after }) =>
      `${who} a demandé un appel au ${phone(after.to) ?? "téléphone"} pour enregistrer un message d'accueil`,
  },

  "support.message_sent": {
    kind: "settings",
    en: ({ who }) => `${who} sent Loonext a message`,
    fr: ({ who }) => `${who} a envoyé un message à Loonext`,
  },
  "settings.changed": {
    kind: "settings",
    en: ({ who, after }) => `${who} ${settingsChanged(after, "en")}`,
    fr: ({ who, after }) => `${who} ${settingsChanged(after, "fr-CA")}`,
  },
  "template.created": {
    kind: "settings",
    en: ({ who, title }) => `${who} created the saved reply ${title}`,
    fr: ({ who, title }) => `${who} a créé la réponse enregistrée ${title}`,
  },
  "template.updated": {
    kind: "settings",
    en: ({ who, title }) => `${who} changed the saved reply ${title}`,
    fr: ({ who, title }) => `${who} a modifié la réponse enregistrée ${title}`,
  },
  "template.deleted": {
    kind: "settings",
    en: ({ who, title }) => `${who} deleted the saved reply ${title}`,
    fr: ({ who, title }) => `${who} a supprimé la réponse enregistrée ${title}`,
  },
  "lead_source.created": {
    kind: "settings",
    en: ({ who, title }) => `${who} added the lead source ${title}`,
    fr: ({ who, title }) => `${who} a ajouté la source de clients ${title}`,
  },
  "lead_source.renamed": {
    kind: "settings",
    en: ({ who, title }) => `${who} renamed a lead source to ${title}`,
    fr: ({ who, title }) => `${who} a renommé une source de clients : ${title}`,
  },
  "lead_source.archived": {
    kind: "settings",
    en: ({ who, title }) => `${who} archived the lead source ${title}`,
    fr: ({ who, title }) => `${who} a archivé la source de clients ${title}`,
  },
  "lead_source.restored": {
    kind: "settings",
    en: ({ who, title }) => `${who} brought back the lead source ${title}`,
    fr: ({ who, title }) => `${who} a rétabli la source de clients ${title}`,
  },
  "calendar.connection_status_changed": {
    kind: "settings",
    en: byStatus(
      {
        active: ({ name }) => `the calendar of ${name} is connected`,
        reauth_required: ({ name }) => `the calendar of ${name} needs to be connected again`,
      },
      ({ name }) => `the calendar of ${name} was disconnected`,
    ),
    fr: byStatus(
      {
        active: ({ name }) => `le calendrier ${de(name)} est connecté`,
        reauth_required: ({ name }) => `le calendrier ${de(name)} doit être reconnecté`,
      },
      ({ name }) => `le calendrier ${de(name)} a été déconnecté`,
    ),
  },
  "webhook.endpoint_created": {
    kind: "settings",
    en: (subject) => `${subject.who} added a webhook to ${webhookHost(subject)}`,
    fr: (subject) => `${subject.who} a ajouté un webhook vers ${webhookHost(subject)}`,
  },
  "webhook.endpoint_updated": {
    kind: "settings",
    en: (subject) => {
      const { who, before, after } = subject;
      const verb = before.active === after.active
        ? "changed"
        : (after.active === true ? "turned on" : "turned off");
      return `${who} ${verb} the webhook to ${webhookHost(subject)}`;
    },
    fr: (subject) => {
      const { who, before, after } = subject;
      const verb = before.active === after.active
        ? "modifié"
        : (after.active === true ? "activé" : "désactivé");
      return `${who} a ${verb} le webhook vers ${webhookHost(subject)}`;
    },
  },
  "webhook.endpoint_deleted": {
    kind: "settings",
    en: (subject) => `${subject.who} deleted the webhook to ${webhookHost(subject)}`,
    fr: (subject) => `${subject.who} a supprimé le webhook vers ${webhookHost(subject)}`,
  },
  "webhook.endpoint_disabled": {
    kind: "settings",
    en: (subject) => `${subject.who} turned off the webhook to ${webhookHost(subject)}`,
    fr: (subject) => `${subject.who} a désactivé le webhook vers ${webhookHost(subject)}`,
  },
  "webhook.secret_rotated": {
    kind: "settings",
    en: (subject) => `${subject.who} replaced the secret of the webhook to ${webhookHost(subject)}`,
    fr: (subject) => `${subject.who} a remplacé le secret du webhook vers ${webhookHost(subject)}`,
  },
  "api_key.created": {
    kind: "settings",
    en: ({ who, title }) => `${who} created the API key ${title}`,
    fr: ({ who, title }) => `${who} a créé la clé API ${title}`,
  },
  "api_key.revoked": {
    kind: "settings",
    en: ({ who, title }) => `${who} revoked the API key ${title}`,
    fr: ({ who, title }) => `${who} a révoqué la clé API ${title}`,
  },
  "app_connection.allowed": {
    kind: "settings",
    en: ({ who }) => `${who} allowed an app to connect`,
    fr: ({ who }) => `${who} a autorisé la connexion d'une application`,
  },
  "app_connection.ended": {
    kind: "settings",
    en: ({ who }) => `${who} disconnected an app because a copy of its access was used`,
    fr: ({ who }) => `${who} a déconnecté une application, car une copie de son accès a été utilisée`,
  },
  "app_connection.disconnected": {
    kind: "settings",
    en: ({ who }) => `${who} disconnected an app`,
    fr: ({ who }) => `${who} a déconnecté une application`,
  },
  "app_connection.paused": {
    kind: "settings",
    en: ({ who }) => `${who} paused a connected app`,
    fr: ({ who }) => `${who} a mis en pause une application connectée`,
  },
  "app_connection.turned_on": {
    kind: "settings",
    en: ({ who }) => `${who} turned a paused app back on`,
    fr: ({ who }) => `${who} a réactivé une application en pause`,
  },
  "crew_apps.switched_on": {
    kind: "settings",
    en: ({ who }) => `${who} let crew members connect their own apps`,
    fr: ({ who }) => `${who} a permis aux membres de l'équipe de connecter leurs propres applications`,
  },
  "crew_apps.switched_off": {
    kind: "settings",
    en: ({ who }) => `${who} stopped crew members' own apps`,
    fr: ({ who }) => `${who} a arrêté les applications des membres de l'équipe`,
  },
  "app_connection.refresh_sent_twice": {
    kind: "settings",
    en: ({ who }) => `${who} refused a request that a connected app sent twice`,
    fr: ({ who }) => `${who} a refusé une demande qu'une application connectée a envoyée deux fois`,
  },
  "app_limit.changed": {
    kind: "settings",
    en: ({ who }) => `${who} changed a limit for connected apps`,
    fr: ({ who }) => `${who} a modifié une limite des applications connectées`,
  },

  "company_app.created": {
    kind: "settings",
    en: ({ who, title }) => `${who} created the app ${title}`,
    fr: ({ who, title }) => `${who} a créé l'application ${title}`,
  },
  "company_app.changed": {
    kind: "settings",
    en: ({ who, title }) => `${who} changed what the app ${title} can do`,
    fr: ({ who, title }) => `${who} a modifié ce que l'application ${title} peut faire`,
  },
  "company_app.token_replaced": {
    kind: "settings",
    en: ({ who, title }) => `${who} replaced the token of the app ${title}`,
    fr: ({ who, title }) => `${who} a remplacé le jeton de l'application ${title}`,
  },
  "company_app.renamed": {
    kind: "settings",
    en: ({ who, title }) => `${who} renamed an app to ${title}`,
    fr: ({ who, title }) => `${who} a renommé une application en ${title}`,
  },
  "company_app.removed": {
    kind: "settings",
    en: ({ who, title }) => `${who} removed the app ${title}`,
    fr: ({ who, title }) => `${who} a supprimé l'application ${title}`,
  },

  "billing.plan_changed": {
    kind: "billing",
    en: ({ who, after, reader }) => {
      const name = plan(after.plan, "en");
      if (after.pending_plan === null) return `${who} kept ${name}`;
      const from = day(after.effective_at, reader);
      return `${who} switched to ${name}${from === null ? "" : ` from ${from}`}`;
    },
    fr: ({ who, after, reader }) => {
      const name = plan(after.plan, "fr-CA");
      if (after.pending_plan === null) return `${who} a gardé ${name}`;
      const from = day(after.effective_at, reader);
      return `${who} a choisi ${name}${from === null ? "" : ` à partir du ${from}`}`;
    },
  },
  "billing.module_changed": {
    kind: "billing",
    en: (subject) =>
      `${subject.who} ${subject.after.enabled === true ? "added" : "removed"} ${addOn(subject)}`,
    fr: (subject) =>
      `${subject.who} a ${subject.after.enabled === true ? "ajouté" : "retiré"} ${addOn(subject)}`,
  },
  "billing.paused": {
    kind: "billing",
    en: ({ who }) => `${who} paused the plan`,
    fr: ({ who }) => `${who} a mis le forfait en pause`,
  },
  "billing.resumed": {
    kind: "billing",
    en: ({ who }) => `${who} resumed the plan`,
    fr: ({ who }) => `${who} a repris le forfait`,
  },
  "billing.cancellation_scheduled": {
    kind: "billing",
    en: ({ after, reader }) => {
      const on = day(after.current_period_end, reader);
      return on === null ? "the plan is set to end" : `the plan is set to end on ${on}`;
    },
    fr: ({ after, reader }) => {
      const on = day(after.current_period_end, reader);
      return on === null ? "le forfait va prendre fin" : `le forfait prendra fin le ${on}`;
    },
  },
  "billing.number_reinstated": {
    kind: "billing",
    en: ({ who, name }) => `${who} paid to bring back ${name}`,
    fr: ({ who, name }) => `${who} a payé pour récupérer ${name}`,
  },
  "billing.disputed": {
    kind: "billing",
    en: () => `a payment to ${COMPANY_NAME} was disputed with the bank`,
    fr: () => `un paiement à ${COMPANY_NAME} a été contesté auprès de la banque`,
  },
  "billing.dispute_status_changed": {
    kind: "billing",
    en: byStatus(
      {
        won: () => `the disputed payment to ${COMPANY_NAME} stands`,
        lost: () => `the disputed payment to ${COMPANY_NAME} was refunded`,
      },
      () => `the disputed payment to ${COMPANY_NAME} is being reviewed`,
    ),
    fr: byStatus(
      {
        won: () => `le paiement contesté à ${COMPANY_NAME} est maintenu`,
        lost: () => `le paiement contesté à ${COMPANY_NAME} a été remboursé`,
      },
      () => `le paiement contesté à ${COMPANY_NAME} est en cours d'examen`,
    ),
  },
  "billing.subscription_status_changed": {
    kind: "billing",
    en: byStatus(
      {
        incomplete: () => "the plan is waiting for its first payment",
        incomplete_expired: () => "the first payment for the plan never went through",
        active: () => "the plan is active",
        past_due: () => "a payment for the plan didn't go through",
        unpaid: () => "the plan is unpaid",
        canceled: () => "the plan ended",
      },
      () => "the plan changed",
    ),
    fr: byStatus(
      {
        incomplete: () => "le forfait attend son premier paiement",
        incomplete_expired: () => "le premier paiement du forfait n'a jamais été effectué",
        active: () => "le forfait est actif",
        past_due: () => "un paiement du forfait a échoué",
        unpaid: () => "le forfait est impayé",
        canceled: () => "le forfait a pris fin",
      },
      () => "le forfait a changé",
    ),
  },
  "payments.account_connected": {
    kind: "billing",
    en: ({ who }) => `${who} connected Stripe to take payments`,
    fr: ({ who }) => `${who} a connecté Stripe pour recevoir des paiements`,
  },
  "payments.request_sent": {
    kind: "billing",
    en: (subject) => `${subject.who} asked ${subject.name} for ${money(subject)}`,
    fr: (subject) => `${subject.who} a demandé ${money(subject)} à ${subject.name}`,
  },
  "payments.request_cancelled": {
    kind: "billing",
    en: ({ who, name }) => `${who} cancelled the payment request to ${name}`,
    fr: ({ who, name }) => `${who} a annulé la demande de paiement à ${name}`,
  },
  "payments.paid_by_hand": {
    kind: "billing",
    en: (subject) => `${subject.who} recorded ${money(subject)} from ${subject.name}`,
    fr: (subject) => `${subject.who} a noté ${money(subject)} de ${subject.name}`,
  },
  "payments.marked_unpaid": {
    kind: "billing",
    en: (subject) => `${subject.who} marked ${money(subject)} from ${subject.name} as still owed`,
    fr: (subject) => `${subject.who} a indiqué que ${money(subject)} de ${subject.name} sont toujours dus`,
  },
  "payments.amount_owed": {
    kind: "billing",
    en: (subject) => `${subject.who} noted that ${subject.name} owes ${money(subject)}`,
    fr: (subject) => `${subject.who} a noté que ${subject.name} doit ${money(subject)}`,
  },
  "payments.request_status_changed": {
    kind: "billing",
    en: byStatus(
      {
        paid: ({ name }) => `${name} paid the payment request`,
        expired: ({ name }) => `the payment request to ${name} expired`,
      },
      ({ name }) => `the payment request to ${name} changed`,
    ),
    fr: byStatus(
      {
        paid: ({ name }) => `${name} a payé la demande de paiement`,
        expired: ({ name }) => `la demande de paiement à ${name} a expiré`,
      },
      ({ name }) => `la demande de paiement à ${name} a changé`,
    ),
  },
  "workspace.closed": {
    kind: "billing",
    en: ({ who }) => `${who} closed the workspace`,
    fr: ({ who }) => `${who} a fermé l'espace de travail`,
  },
  "workspace.reopened": {
    kind: "billing",
    en: ({ who }) => `${who} reopened the workspace`,
    fr: ({ who }) => `${who} a rouvert l'espace de travail`,
  },
  "workspace.changes_stopped": {
    kind: "team",
    en: ({ who }) => `${who} said a change wasn't theirs, so deleting, exporting and team changes stopped for 72 hours`,
    fr: ({ who }) => `${who} a signalé un changement qui n'était pas le sien, et les suppressions, les exportations et les changements d'équipe sont bloqués pendant 72 heures`,
  },
  // D337: what our own support did. The workspace reads it, without who of us it was.
  "support.looked_at": {
    kind: "team",
    // It is written down later, so that whoever got in can't read it first.
    en: ({ after, reader }) => {
      const on = day(after.looked_at, reader);
      return `${COMPANY_NAME} support opened this workspace's details${on ? ` on ${on}` : ""}`;
    },
    fr: ({ after, reader }) => {
      const on = day(after.looked_at, reader);
      return `L'équipe de soutien de ${COMPANY_NAME} a ouvert la fiche de cet espace de travail${on ? ` le ${on}` : ""}`;
    },
  },
  "support.locked": {
    kind: "team",
    en: () => `${COMPANY_NAME} support locked this workspace`,
    fr: () => `L'équipe de soutien de ${COMPANY_NAME} a verrouillé cet espace de travail`,
  },
  "support.unlocked": {
    kind: "team",
    en: () => `${COMPANY_NAME} support unlocked this workspace`,
    fr: () => `L'équipe de soutien de ${COMPANY_NAME} a déverrouillé cet espace de travail`,
  },
  "support.restored": {
    kind: "team",
    en: () => `${COMPANY_NAME} support started bringing records back from a copy`,
    fr: () => `L'équipe de soutien de ${COMPANY_NAME} a commencé à récupérer des données à partir d'une copie`,
  },
  "support.taken_back": {
    kind: "team",
    en: () => `${COMPANY_NAME} support started taking back the records it had brought back`,
    fr: () => `L'équipe de soutien de ${COMPANY_NAME} a commencé à annuler cette récupération`,
  },
  "support.given_back": {
    kind: "team",
    en: () => `${COMPANY_NAME} support gave this workspace back to its owner`,
    fr: () => `L'équipe de soutien de ${COMPANY_NAME} a rendu cet espace de travail à son propriétaire`,
  },
  "aup.rate_limited": {
    kind: "billing",
    en: () => `${COMPANY_NAME} limited how fast this workspace can text`,
    fr: () => `${COMPANY_NAME} a limité la vitesse d'envoi des textos`,
  },
  "aup.suspended": {
    kind: "billing",
    en: () => `${COMPANY_NAME} stopped this workspace from texting`,
    fr: () => `${COMPANY_NAME} a suspendu l'envoi de textos`,
  },
  "aup.lifted": {
    kind: "billing",
    en: () => `${COMPANY_NAME} lifted the limit on texting`,
    fr: () => `${COMPANY_NAME} a levé la limite sur les textos`,
  },
};

function subjectName(row: AuditSentenceRow, before: Details, after: Details): string | null {
  return phone(
    [row.target_name, after.name, before.name, after.email, after.from, after.phone,
      after.phone_e164, before.phone_e164].find((value) => text(value) !== null),
  );
}

export function auditSentence(row: AuditSentenceRow, reader: AuditReader): string {
  const { locale } = reader;
  const before = row.before ?? {};
  const after = row.after ?? {};
  const name = subjectName(row, before, after);
  const noun = pick(NOUNS[row.target_type] ?? CUSTOMER_NOUN, locale);
  const system = row.actor_user_id === null ? COMPANY_NAME : null;
  const title = name === null ? noun : quoted(name, locale);
  const recordName = row.target_type === "task" ? title : record(row.target_type, name ?? noun, locale);
  const subject: Subject = {
    who: text(row.actor_name) ?? system ?? (locale === "en" ? "Someone" : "Quelqu'un"),
    name: row.action.startsWith("record.") ? recordName : name ?? noun,
    title,
    before,
    after,
    reader,
  };
  const line = (AUDIT_LINES as Record<string, AuditLine | undefined>)[row.action];
  if (!line) {
    // Written by a newer deploy than this one: a gap would read as nothing happened.
    return locale === "en" ? `${subject.who} made a change` : `${subject.who} a fait un changement`;
  }
  return capitalized(locale === "en" ? line.en(subject) : line.fr(subject));
}

export function auditActionsOfKind(kind: AuditKind): AuditAction[] {
  return (Object.keys(AUDIT_LINES) as AuditAction[]).filter(
    (action) => AUDIT_LINES[action].kind === kind,
  );
}
