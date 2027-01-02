import type { Locale } from "./locale";
import type { SettingsSectionId } from "./settings-visibility";

/** The website, or the iPhone and Android apps. */
export type SettingsClient = "web" | "phone";

/**
 * #719: every setting, findable by what a person would type.
 *
 * One entry per setting card on a settings page. `anchor` is the DOM id on the
 * card, so a result opens the right page and scrolls to the setting. The first
 * word of each list is the label shown in a result; the rest are synonyms
 * ("tz" finds the time zone, "quiet" finds quiet hours). A web guard test
 * fails when an anchor is not an `id` on a settings page, is used twice, or
 * a card on a settings page is missing from this list.
 */
export interface SettingsIndexEntry {
  id: string;
  section: SettingsSectionId;
  anchor: string;
  /** The slug of the page when the section has more than one. */
  page?: string;
  /** The clients that have this setting, when it is not all of them. */
  only?: SettingsClient;
  en: readonly string[];
  fr: readonly string[];
}

function entry(
  section: SettingsSectionId,
  anchor: string,
  en: readonly string[],
  fr: readonly string[],
  page?: string,
): SettingsIndexEntry {
  // Both languages are required to build a row, so no setting can ship in one.
  const words: Record<Locale, readonly string[]> = { en, "fr-CA": fr };
  return {
    id: `${section}:${anchor}`,
    section,
    anchor,
    en: words.en,
    fr: words["fr-CA"],
    ...(page ? { page } : {}),
  };
}

/** A setting that only the website, or only the phone apps, have. */
function only(client: SettingsClient, row: SettingsIndexEntry): SettingsIndexEntry {
  return { ...row, only: client };
}

export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  // Workspace
  entry("workspace", "workspace-name",
    ["Business name", "company name", "workspace name", "rename", "logo", "brand", "branding", "name"],
    ["Nom de l'entreprise", "nom du commerce", "nom de l'espace", "renommer", "logo", "marque", "image de marque"]),
  entry("workspace", "business-identification",
    ["Business identification", "legal name", "ein", "business number", "address", "website", "registration", "brand"],
    ["Identification de l'entreprise", "nom légal", "numéro d'entreprise", "adresse", "site web", "enregistrement", "marque"]),
  entry("workspace", "time-zone",
    ["Time zone", "timezone", "tz", "clock", "hours", "quiet", "region"],
    ["Fuseau horaire", "heure", "horloge", "heures", "fuseau", "région"]),
  entry("workspace", "signature",
    ["Sign your first text", "sign your texts", "signature", "sign off", "company name in texts", "name on texts"],
    ["Signer votre premier texto", "signer vos textos", "signature", "nom dans les textos"]),
  entry("workspace", "night-texting",
    ["Ask before texting at night", "texting a new customer", "night", "quiet hours", "after hours", "late texts", "overnight"],
    ["Demander avant de texter la nuit", "texter un nouveau client", "nuit", "heures de silence", "après les heures", "tard"]),
  entry("workspace", "language",
    ["Language of automatic texts", "language", "french", "english", "locale", "translate", "francais"],
    ["Langue des textos automatiques", "langue", "français", "anglais", "traduire", "english"]),
  entry("workspace", "contact-fields",
    ["Contact fields", "custom fields", "extra fields", "customer fields", "properties"],
    ["Champs des clients", "champs personnalisés", "champs", "propriétés"]),
  entry("workspace", "export-data",
    ["Export your data", "download data", "backup", "csv", "export"],
    ["Exporter vos données", "télécharger", "sauvegarde", "csv", "exportation"]),
  entry("workspace", "close-workspace",
    ["Close this workspace", "delete workspace", "cancel everything", "shut down", "close"],
    ["Fermer cet espace", "supprimer l'espace", "tout fermer", "fermeture"]),

  // Team
  entry("team", "team-invites",
    ["Invite a teammate", "invites", "add a teammate", "add member", "invitation"],
    ["Inviter un coéquipier", "invitations", "ajouter un coéquipier", "ajouter un membre"]),
  entry("team", "team-members",
    ["Members", "team", "crew", "roles", "admins", "remove member", "permissions", "staff"],
    ["Membres", "équipe", "rôles", "administrateurs", "retirer un membre", "permissions", "personnel"]),
  entry("team", "ownership",
    ["Ownership", "owner", "backup owner", "transfer ownership", "hand over", "succession"],
    ["Propriété", "propriétaire", "propriétaire de relève", "transférer la propriété", "céder", "succession"]),
  entry("team", "team-results",
    ["Show results for each person", "reply times by person", "response times", "ratings by person", "team results", "performance", "leaderboard"],
    ["Afficher les résultats de chaque personne", "délais de réponse par personne", "temps de réponse", "notes par personne", "résultats de l'équipe", "rendement"]),
  entry("team", "require-two-factor",
    ["Require two-factor for everyone", "2fa", "mfa", "security", "two step", "authenticator"],
    ["Exiger la double authentification", "2fa", "mfa", "sécurité", "deux étapes"]),

  // Numbers
  entry("numbers", "numbers-list",
    ["Your numbers", "number hours", "hours for a number", "time zone for a number", "number name", "caller id", "release a number", "phone number", "line"],
    ["Vos numéros", "heures d'un numéro", "fuseau horaire d'un numéro", "nom du numéro", "libérer un numéro", "téléphone", "ligne"]),
  entry("numbers", "lead-sources",
    ["Where customers come from", "lead sources", "source", "referral source", "marketing", "attribution"],
    ["D'où viennent les clients", "sources de clients", "source", "marketing", "attribution"]),
  entry("numbers", "my-access",
    ["What you can reach", "my numbers", "my access", "which numbers", "access"],
    ["Ce que vous pouvez joindre", "mes numéros", "mon accès", "accès"]),
  entry("numbers", "add-number",
    ["Add a number", "buy a number", "new number", "second number", "extra number"],
    ["Ajouter un numéro", "acheter un numéro", "nouveau numéro", "deuxième numéro", "numéro supplémentaire"]),
  entry("numbers", "port-number",
    ["Bring your existing number", "port in", "porting", "transfer a number", "move number", "keep my number", "existing number", "switch carrier"],
    ["Amener votre numéro actuel", "portabilité", "transférer un numéro", "déménager un numéro", "garder mon numéro", "numéro existant", "changer de fournisseur"]),
  entry("numbers", "us-texting",
    ["US texting", "canada to us", "american texting", "texting in the us", "enable us"],
    ["Textos aux États-Unis", "textos américains", "activer les États-Unis"]),
  entry("numbers", "us-registration",
    ["US texting registration", "10dlc", "a2p", "brand registration", "campaign", "carrier approval", "verification"],
    ["Enregistrement des textos américains", "10dlc", "a2p", "approbation", "vérification"]),
  entry("numbers", "text-enable",
    ["Add texting to a landline", "landline", "text enable", "hosted number", "keep my landline"],
    ["Ajouter les textos à une ligne fixe", "ligne fixe", "activer les textos", "numéro hébergé"]),
  entry("numbers", "website-widget",
    ["Text us button for your website", "website widget", "web chat", "embed", "button", "site"],
    ["Bouton Textez-nous pour votre site", "widget", "clavardage", "intégrer", "bouton", "site web"]),

  // Hours
  entry("hours", "business-hours",
    ["Business hours", "hours", "open", "schedule", "time zone", "timezone", "opening hours", "weekly hours"],
    ["Heures d'ouverture", "heures", "horaire", "fuseau horaire", "heures d'affaires"],
    "business-hours"),
  entry("hours", "closed-dates",
    ["Closed dates", "holidays", "days off", "vacation", "time zone", "closure", "stat holiday"],
    ["Dates de fermeture", "jours fériés", "congés", "vacances", "fuseau horaire", "fermeture"],
    "business-hours"),
  entry("hours", "on-call",
    ["On call", "after hours calls", "tonight", "who is on call", "rotation", "duty"],
    ["De garde", "garde", "ce soir", "qui est de garde", "rotation"],
    "business-hours"),

  // Automatic texts
  entry("hours", "missed-call-text-back",
    ["Text back missed calls", "missed call", "text back", "automatic texts", "auto text", "mctb"],
    ["Répondre par texto aux appels manqués", "appel manqué", "texto de rappel", "textos automatiques", "rappeler"],
    "automatic-texts"),
  entry("hours", "away-reply",
    ["Text customers back when you're closed", "away reply", "auto reply", "after hours reply", "out of office", "vacation", "autoresponder"],
    ["Répondre aux clients par texto quand vous êtes fermé", "réponse d'absence", "réponse automatique", "hors des heures", "vacances", "absence"],
    "automatic-texts"),
  entry("hours", "emergency-words",
    ["Alert everyone about an emergency", "emergency texts", "emergency words", "emergency reply", "urgent", "keywords", "emergency", "flood", "burst pipe"],
    ["Alerter tout le monde en cas d'urgence", "textos d'urgence", "mots d'urgence", "réponse d'urgence", "urgence", "mots-clés", "urgent"],
    "automatic-texts"),
  entry("hours", "front-desk",
    ["Ask new customers a few questions", "front desk", "new customer questions", "intake", "receptionist", "ask for the address", "ask for a photo"],
    ["Poser quelques questions aux nouveaux clients", "accueil", "questions", "nouveau client", "réceptionniste", "demander l'adresse", "demander une photo"],
    "automatic-texts"),
  entry("hours", "appointment-reminders",
    ["Appointment reminders", "reminders", "confirm appointment", "reminder text", "booking"],
    ["Rappels de rendez-vous", "rappels", "confirmer un rendez-vous", "réservation"],
    "automatic-texts"),
  entry("hours", "auto-text-rating",
    ["Ask how it went after a task", "rating question", "after a job", "review request", "rating", "feedback", "stars", "reviews", "survey"],
    ["Demander comment ça s'est passé après une tâche", "question de satisfaction", "après un travail", "demande d'avis", "note", "évaluation", "étoiles", "avis", "sondage"],
    "automatic-texts"),
  entry("hours", "auto-text-reply",
    ["If the customer replies first", "hold a text", "first reply"],
    ["Si le client répond avant", "retenir un texto", "première réponse"],
    "automatic-texts"),
  entry("hours", "auto-text-wait",
    ["How long texts wait", "delay", "wait time", "timing", "follow up delay"],
    ["Combien de temps les textos attendent", "délai", "temps d'attente", "relance"],
    "automatic-texts"),

  // Calling
  entry("calling", "voicemail",
    ["Voicemail", "greeting", "transcript", "message box", "answering machine", "record greeting", "custom greeting", "recording", "own voice"],
    ["Messagerie vocale", "message d'accueil", "transcription", "boîte vocale", "répondeur", "enregistrer un message", "message d'accueil personnalisé", "enregistrement", "votre propre voix"]),
  entry("calling", "call-screening",
    ["Call screening", "spam calls", "robocalls", "block calls", "screen", "unknown callers"],
    ["Filtrage des appels", "appels indésirables", "bloquer les appels", "appelants inconnus"]),
  entry("calling", "caller-id",
    ["Caller ID", "cnam", "outgoing name", "business name on calls", "display name on calls"],
    ["Identification de l'appelant", "cnam", "nom affiché", "nom sur les appels"]),
  entry("calling", "after-hours-calls",
    ["After hours calls", "calls at night", "forward after hours", "closed calls"],
    ["Appels après les heures", "appels la nuit", "transfert après les heures"]),
  entry("calling", "phone-ringing",
    ["How the phones ring", "ring", "ring order", "forward calls", "who answers", "ring group", "simultaneous"],
    ["Comment les téléphones sonnent", "sonnerie", "ordre de sonnerie", "transférer les appels", "qui répond"]),

  // Templates
  entry("templates", "templates-list",
    ["Saved replies", "templates", "quick replies", "canned replies", "snippets", "macros"],
    ["Réponses enregistrées", "modèles", "réponses rapides", "réponses préenregistrées", "extraits", "macros"]),
  entry("templates", "tags",
    ["Tags", "labels", "categories", "colors"],
    ["Étiquettes", "libellés", "catégories", "couleurs"]),
  entry("templates", "tag-lock",
    ["Who can create tags", "tag permissions", "lock tags", "restrict tags"],
    ["Qui peut créer des étiquettes", "permissions des étiquettes", "verrouiller les étiquettes"]),

  // AI
  entry("ai", "ai-business",
    ["What your business does", "lou", "ai", "business context", "about my business", "knowledge", "services", "assistant"],
    ["Ce que fait votre entreprise", "lou", "ia", "contexte", "à propos de mon entreprise", "services", "assistant"]),
  entry("ai", "ai-replies",
    ["Draft a reply", "reply drafts", "suggested replies", "lou drafts", "ai"],
    ["Rédiger une réponse", "brouillons de réponse", "réponses suggérées", "ia"]),
  entry("ai", "ai-catchup",
    ["Catch up on a long conversation", "thread summary", "summarize", "recap"],
    ["Résumer une conversation", "rattrapage", "résumé de conversation"]),
  entry("ai", "ai-task",
    ["Fill in a task", "ai tasks", "lou tasks", "task address", "due date", "assistant"],
    ["Remplir une tâche", "tâches ia", "adresse de la tâche", "date d'échéance", "assistant"]),
  entry("ai", "ai-voicemail",
    ["Write out a voicemail", "transcribe", "transcript", "voicemail to text", "ai voicemail"],
    ["Transcrire un message vocal", "transcription", "messagerie vocale", "ia"]),
  entry("ai", "ai-intake",
    ["Pick out what a caller needs", "voicemail summary", "voicemail request", "voicemail address"],
    ["Dégager la demande", "résumé de messagerie", "demande", "adresse"]),
  entry("ai", "ai-wrapup",
    ["Write down your call notes", "call summary", "wrap up", "dictate", "microphone", "ai notes"],
    ["Noter votre appel", "résumé d'appel", "notes d'appel", "dicter", "micro"]),

  // Usage
  entry("usage", "usage-this-period",
    ["This period", "usage", "messages used", "fair use", "allowance", "how many texts", "minutes"],
    ["Cette période", "utilisation", "messages utilisés", "utilisation équitable", "combien de textos", "minutes"]),
  entry("usage", "usage-lou",
    ["Lou this month", "lou usage", "ai usage"],
    ["Lou ce mois-ci", "utilisation de lou", "utilisation ia"]),
  entry("usage", "usage-history",
    ["Messages by month", "usage history", "last 6 months", "past usage", "chart", "trend"],
    ["Messages par mois", "6 derniers mois", "historique d'utilisation", "graphique", "tendance"]),
  entry("usage", "usage-counting",
    ["How messages are counted", "segments", "sms length", "mms", "counting", "billing units"],
    ["Comment les messages sont comptés", "segments", "longueur", "mms", "comptage"]),
  entry("usage", "usage-delivery",
    ["Texts delivered", "delivery", "undelivered", "failed texts", "delivery rate", "carrier blocking"],
    ["Textos livrés", "livraison", "non livrés", "textos échoués", "taux de livraison"]),
  entry("usage", "spending-cap",
    ["Spending cap", "limit", "budget", "overage", "max spend", "cap"],
    ["Plafond de dépenses", "limite", "budget", "dépassement", "plafond"]),
  entry("usage", "usage-export",
    ["Export usage", "usage csv", "download usage", "report"],
    ["Exporter l'utilisation", "csv d'utilisation", "télécharger", "rapport"]),

  // Billing
  entry("billing", "subscription",
    ["Subscription", "billing", "plan status", "renewal", "renews", "trial", "upgrade", "downgrade"],
    ["Abonnement", "facturation", "statut du forfait", "renouvellement", "essai", "mise à niveau"]),
  entry("billing", "plan",
    ["Plan", "pricing", "seats", "pick a plan", "change plan", "price"],
    ["Forfait", "tarifs", "sièges", "choisir un forfait", "changer de forfait", "prix"]),
  entry("billing", "payment-invoices",
    ["Payment and invoices", "billing", "credit card", "card", "receipts", "invoice", "billing email", "tax", "payment method"],
    ["Paiement et factures", "facturation", "carte de crédit", "carte", "reçus", "facture", "taxes", "mode de paiement"]),
  entry("billing", "cancel-subscription",
    ["Cancel", "cancel subscription", "stop billing", "end plan", "unsubscribe"],
    ["Résilier", "annuler", "annuler l'abonnement", "arrêter la facturation"]),
  entry("billing", "pause-plan",
    ["Pause your plan", "pause", "seasonal", "winter break", "hold"],
    ["Mettre le forfait en pause", "pause", "saisonnier", "suspendre"]),
  entry("billing", "held-numbers",
    ["Held numbers", "kept numbers", "keep my number", "numbers on hold", "reserved numbers"],
    ["Numéros conservés", "garder mon numéro", "numéros en attente", "numéros réservés"]),
  entry("billing", "off-ramp",
    ["Tell your customers where you went", "closing", "going out of business", "forwarding message", "wind down", "leaving"],
    ["Dites à vos clients où vous êtes allé", "fermeture", "cessation", "message de transfert"]),
  entry("billing", "add-ons",
    ["Add-ons", "modules", "extras", "voice", "canada regions", "addon"],
    ["Modules complémentaires", "modules", "extras", "voix", "régions du canada"]),
  entry("billing", "prepaid-year",
    ["Pay for a year", "annual", "yearly", "prepay", "discount", "your year"],
    ["Payer pour un an", "annuel", "prépayer", "rabais", "votre année"]),
  entry("billing", "referral",
    ["Refer another business", "referral", "free month", "invite a friend", "credit", "refer", "share"],
    ["Recommander Loonext", "parrainage", "mois gratuit", "inviter un ami", "crédit", "recommander"]),

  // Payments
  entry("payments", "payments-setup",
    ["Get paid by text", "Getting paid", "payments", "stripe", "text to pay", "payment link", "collect money", "bank account", "invoices", "card payments"],
    ["Se faire payer par texto", "Encaisser les paiements", "paiements", "stripe", "lien de paiement", "encaisser", "compte bancaire", "factures"]),

  // Audit log (#755: "History" and "Activity log" before)
  entry("history", "audit-log",
    ["Audit log", "history", "activity log", "audit", "who changed", "log", "deleted"],
    ["Journal d'audit", "historique", "journal d'activité", "audit", "qui a modifié", "journal", "supprimé"]),

  // Notifications
  entry("notifications", "notification-types",
    ["How we reach you", "notifications", "alerts", "push", "email alerts", "sounds", "mute"],
    ["Comment nous vous joignons", "notifications", "alertes", "push", "courriels", "sons", "sourdine"]),
  entry("notifications", "delivery-modes",
    ["When push notifications arrive", "delivery mode", "digest", "daily summary", "group notifications", "how often", "notification delivery"],
    ["Quand arrivent les notifications poussées", "mode de livraison", "résumé quotidien", "regrouper", "fréquence des notifications"]),
  entry("notifications", "quiet-hours-row",
    ["Quiet hours", "do not disturb", "dnd", "night", "silent", "time zone", "sleep", "mute at night"],
    ["Heures de silence", "ne pas déranger", "nuit", "silencieux", "fuseau horaire", "sommeil"]),
  entry("notifications", "team-notifications",
    ["For everyone on your team", "lock screen", "message preview", "hide message text", "privacy", "whole crew", "unanswered", "escalate"],
    ["Pour toute votre équipe", "écran verrouillé", "aperçu du message", "masquer le texte", "confidentialité", "toute l'équipe", "sans réponse"]),

  // Account
  entry("account", "display-name",
    ["Name", "profile", "my name", "display name", "avatar", "photo", "picture"],
    ["Nom", "profil", "mon nom", "nom affiché", "avatar", "photo"]),
  entry("account", "your-language",
    ["Your language", "app language", "french", "english", "français", "translate"],
    ["Votre langue", "langue de l'application", "anglais", "français", "english", "traduire"]),
  entry("account", "theme",
    ["Theme", "dark mode", "light mode", "appearance", "colors", "night mode"],
    ["Thème", "mode sombre", "mode clair", "apparence", "couleurs", "mode nuit"]),
  only("web", entry("account", "shortcuts",
    ["Keyboard shortcuts", "hotkeys", "keys", "command palette", "shortcut"],
    ["Raccourcis clavier", "touches", "palette de commandes", "raccourci"])),
  entry("account", "change-email",
    ["Email", "change email", "email address", "login email"],
    ["Courriel", "changer le courriel", "adresse courriel", "adresse e-mail"]),
  entry("account", "change-password",
    ["Password", "change password", "reset password", "set password", "forgot", "sign-in methods", "login", "google sign in", "apple sign in", "linked accounts", "connected accounts"],
    ["Mot de passe", "changer le mot de passe", "réinitialiser", "oublié", "méthodes de connexion", "connexion", "comptes liés", "comptes connectés"]),
  entry("account", "two-factor",
    ["Two-factor authentication", "2fa", "mfa", "authenticator", "security", "recovery codes", "totp", "passkey"],
    ["Double authentification", "authentification à deux facteurs", "2fa", "mfa", "sécurité", "codes de récupération", "clé d'accès"]),
  entry("account", "calendar",
    ["Calendar", "two-way calendar sync", "google calendar", "outlook", "calendar connection", "sync tasks", "calendar feed", "ics", "subscribe calendar", "apple calendar", "calendar link"],
    ["Calendrier", "synchronisation bidirectionnelle du calendrier", "google agenda", "outlook", "connexion au calendrier", "agenda", "flux de calendrier", "ics", "s'abonner au calendrier", "lien de calendrier"]),
  entry("account", "sign-out",
    ["Sign out", "log out", "logout", "leave"],
    ["Se déconnecter", "déconnexion", "quitter"]),
  entry("account", "leave-workspace",
    ["Leave workspace", "quit", "exit", "leave"],
    ["Quitter l'espace de travail", "partir", "quitter"]),
  entry("account", "delete-account",
    ["Delete account", "remove account", "close account", "erase me", "privacy"],
    ["Supprimer le compte", "effacer mon compte", "fermer le compte", "confidentialité"]),

  // Devices
  entry("devices", "my-devices",
    ["Your devices", "sessions", "signed in", "log out everywhere", "browsers", "phones", "sign out other devices"],
    ["Vos appareils", "sessions", "connecté", "se déconnecter partout", "navigateurs", "téléphones"]),
  entry("devices", "crew-devices",
    ["Your team's devices", "crew devices", "member sessions", "lost phone", "revoke"],
    ["Les appareils de votre équipe", "sessions des membres", "téléphone perdu", "révoquer"]),
  only("phone", entry("devices", "app-lock",
    ["Lock the app", "app lock", "face id", "touch id", "fingerprint", "biometrics", "passcode", "pin", "unlock", "security"],
    ["Verrouiller l'application", "verrou", "verrouillage", "face id", "touch id", "empreinte", "biométrie", "code", "nip", "déverrouiller", "sécurité"])),
  only("phone", entry("devices", "mobile-data",
    ["Full-size photos on Wi-Fi only", "mobile data", "cellular", "data usage", "data saver", "wifi", "roaming", "photo quality"],
    ["Photos en pleine résolution sur Wi-Fi seulement", "données mobiles", "données cellulaires", "forfait de données", "wifi", "itinérance", "qualité des photos"])),

  // Help
  entry("help", "help-message",
    ["Send us a message", "contact", "support", "help", "contact us", "email us", "talk to a human", "customer service", "report a problem", "feedback", "suggestion", "idea", "feature request", "response time"],
    ["Envoyez-nous un message", "contact", "soutien", "aide", "nous joindre", "écrivez-nous", "service à la clientèle", "signaler un problème", "commentaires", "suggestion", "idée", "demande de fonctionnalité", "temps de réponse"]),
  entry("help", "help-faq",
    ["Common questions", "faq", "questions", "how do i", "answers"],
    ["Questions fréquentes", "questions courantes", "faq", "questions", "comment faire", "réponses"]),

  // What's new
  entry("whatsNew", "whats-new-feed",
    ["What's new", "changelog", "updates", "release notes", "new features", "news"],
    ["Quoi de neuf", "journal des modifications", "mises à jour", "notes de version", "nouveautés"]),

  // Developers
  entry("webhooks", "webhook-add",
    ["Webhooks", "integrations", "zapier", "connections", "endpoint", "notify my system", "callback", "url"],
    ["Webhooks", "intégrations", "zapier", "connexions", "point de terminaison", "rappel", "url"]),
  entry("apiKeys", "api-key-create",
    ["API keys", "api", "token", "developer", "credentials", "secret", "key"],
    ["Clés d'API", "api", "jeton", "développeur", "identifiants", "secret", "clé"]),
  entry("blockedNumbers", "blocked-list",
    ["Blocked numbers", "block", "spam", "unblock", "robotext", "blacklist", "blocklist"],
    ["Numéros bloqués", "bloquer", "pourriel", "débloquer", "liste noire"]),
];

export type SettingsSearchLocale = "en" | "fr";

export interface SettingsSearchResult {
  entry: SettingsIndexEntry;
  /** The text to show: the entry's first word in the viewer's language. */
  label: string;
  /** 0 when the query matched the label, 1 for a synonym. */
  rank: number;
}

/** Lowercase, accents and punctuation removed, one space between words. */
export function normalizeSettingsQuery(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Is `a` within one edit (insert, delete, replace, swap) of `b`? */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const gap = a.length - b.length;
  if (Math.abs(gap) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (gap === 0) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return gap > 0 ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** Does `word` start with `token`, give or take one typo in a long token? */
function wordMatches(token: string, word: string, allowTypo: boolean): boolean {
  if (word.startsWith(token)) return true;
  if (!allowTypo || token.length < 4) return false;
  for (const length of [token.length - 1, token.length, token.length + 1]) {
    if (length > 0 && withinOneEdit(token, word.slice(0, length))) return true;
  }
  return false;
}

function phraseMatches(query: string, phrase: string, typos: boolean): boolean {
  const words = phrase.split(" ");
  const tokens = query.split(" ");
  // A typo is forgiven only in a one-word query; across two words it lets
  // "zone" find "one" and the list fills with noise.
  const allowTypo = typos && tokens.length === 1;
  if (tokens.every((token) => words.some((word) => wordMatches(token, word, allowTypo)))) {
    return true;
  }
  // "timezone" typed for "time zone", and the other way round.
  const joined = query.replaceAll(' ', "");
  return joined.length >= 3 && phrase.replaceAll(' ', "").startsWith(joined);
}

/**
 * The settings that match `query`, label matches first, then synonyms, each
 * group in index order. Only sections `canSee` allows are searched, and only
 * the settings this client has. A search that also looks through customers
 * passes `typos: false` once it found any: "Dana" is a name before it is "data".
 */
export function searchSettings(
  query: string,
  locale: SettingsSearchLocale,
  canSee: (section: SettingsSectionId) => boolean,
  client: SettingsClient = "web",
  { typos = true }: { typos?: boolean } = {},
): SettingsSearchResult[] {
  const q = normalizeSettingsQuery(query);
  if (!q) return [];
  const results: SettingsSearchResult[] = [];
  for (const item of SETTINGS_INDEX) {
    if (!canSee(item.section) || (item.only && item.only !== client)) continue;
    const words = locale === "fr" ? item.fr : item.en;
    const [label] = words;
    if (label === undefined) continue;
    const labelMatch = phraseMatches(q, normalizeSettingsQuery(label), typos);
    const rank = labelMatch
      ? 0
      : (words.slice(1).some((word) => phraseMatches(q, normalizeSettingsQuery(word), typos))
        ? 1
        : -1);
    if (rank >= 0) results.push({ entry: item, label, rank });
  }
  return results
    .map((result, index) => ({ result, index }))
    .toSorted((a, b) => a.result.rank - b.result.rank || a.index - b.index)
    .map(({ result }) => result);
}
