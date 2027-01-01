import type { Translated } from "../translated";

/**
 * D138 Rule 10 — the marketing nav's words, in both languages.
 *
 * The other half of the chrome the footer started. Between them they are what
 * every `/fr` page will need before it can have any content of its own.
 *
 * ## The shape, and why the English constants survive it
 *
 * `nav-links.ts` exports `productMenu`, `PRIMARY_CTA_LABEL` and friends as
 * plain values, and two things read them: the pricing page, and
 * `chrome.test.tsx`, which asserts every feature route appears in the nav.
 * Those exports stay exactly as they are — but they are now BUILT from this
 * file's English half rather than typed beside it, so there is one definition
 * of each sentence and the href-coverage test keeps testing hrefs rather than
 * language.
 *
 * ## What is not translated
 *
 * The product names — Loonext, Lou, Heymarket, Quo — and `HVAC`, for the
 * reasons `footer.ts` gives. The competitor figure in the Heymarket line is a
 * price, and it moves: French Canadian writes it `49 $` with the sign after the
 * number and a space before it, which is the OQLF's rule and what a Quebec
 * reader expects on an invoice.
 */
export const navEn = {
  menuProduct: "Product",
  menuTrades: "Who it's for",
  menuCompare: "Compare",

  sharedInbox: "Shared inbox",
  sharedInboxDesc: "Every text in one inbox the whole crew can see.",
  calls: "Team calling",
  callsDesc: "Pick up or transfer a call from any phone.",
  businessNumber: "Your business number",
  businessNumberDesc: "A local number that belongs to the business, not a phone.",
  assistant: "Lou, your AI agent",
  assistantDesc: "Catch up on customer requests and turn them into jobs.",
  tasks: "Tasks",
  tasksDesc: "A text or a call becomes a job with an owner and a date.",
  reminders: "Appointment reminders",
  remindersDesc: "Text customers before a booked visit.",
  contacts: "Contacts",
  contactsDesc: "Every text, call and job for one customer, on one timeline.",
  compliance: "Compliance built in",
  complianceDesc: "Registration, opt-outs, and consent, handled for you.",
  templatesAndTags: "Saved replies and tags",
  templatesAndTagsDesc: "The texts you send all the time, ready to pick.",

  plumbers: "Plumbers",
  plumbersDesc: "Photo triage and on-my-way texts, off your personal cell.",
  hvac: "HVAC",
  hvacDesc: "Triage the no-heat rush without missing a booking.",
  landscapers: "Landscapers",
  landscapersDesc: "Gate codes, reschedules, and add-on asks in one conversation.",
  cleaners: "Cleaners",
  cleanersDesc: "Access notes, confirmations, and reschedules.",
  salons: "Salons",
  salonsDesc: "Confirmations, waitlist fills, and fewer no-shows.",
  contractors: "Contractors",
  contractorsDesc: "Change orders and decisions, in writing, on the record.",

  compareHeymarket: "Loonext vs Heymarket",
  compareHeymarketDesc: "One flat price for the crew vs $49 a person.",
  compareQuo: "Loonext vs Quo",
  compareQuoDesc: "Flat beats per-user, with texts included.",

  pricing: "Pricing",
  pricingDesc: "One flat price a month for the whole crew.",
  contact: "Contact",
  contactDesc: "Questions before you start? Email us, no sales team.",

  ctaPrimary: "Get your number",
  ctaSecondary: "See pricing",
  countryLabel: "Where are your customers?",
  countryUS: "United States",
  countryUSShort: "US",
  countryCanada: "Canada",
  menuTitle: "Navigation menu",
  mobileDescription: "Explore the product, pricing, industries and comparisons.",

  // The nav's own furniture. The three aria labels are copy: a screen reader
  // reads them aloud, and an English one on a French page is the same defect
  // as a visible English label, only harder to notice.
  skipToContent: "Skip to content",
  ariaPrimary: "Primary",
  homeAria: "Loonext home",
  openMenu: "Open menu",
  closeMenu: "Close menu",
  logIn: "Sign in",
} as const;

export const navFr: Translated<typeof navEn> = {
  menuProduct: "Produit",
  menuTrades: "Pour qui",
  menuCompare: "Comparer",

  sharedInbox: "Boîte de réception partagée",
  sharedInboxDesc: "Tous les textos dans une boîte que toute l'équipe voit.",
  calls: "Appels en équipe",
  callsDesc: "Prenez ou transférez un appel à partir de votre téléphone.",
  businessNumber: "Votre numéro d'entreprise",
  businessNumberDesc: "Un numéro local qui appartient à l'entreprise, pas à un téléphone.",
  assistant: "Lou, votre agent IA",
  assistantDesc: "Résume les échanges et vous aide à créer des tâches.",
  tasks: "Tâches",
  tasksDesc: "Un texto ou un appel devient un travail avec un responsable et une date.",
  reminders: "Rappels de rendez-vous",
  remindersDesc: "Envoyez un texto avant une visite planifiée.",
  contacts: "Clients",
  contactsDesc: "Chaque texto, appel et travail d'un client, sur une seule ligne du temps.",
  compliance: "La conformité intégrée",
  complianceDesc: "L'inscription, les désabonnements et le consentement, gérés pour vous.",
  templatesAndTags: "Réponses enregistrées et étiquettes",
  templatesAndTagsDesc: "Les textos que vous envoyez tout le temps, prêts à choisir.",

  plumbers: "Plombiers",
  plumbersDesc: "Le tri par photo et les textos « en route », sans votre cellulaire personnel.",
  hvac: "HVAC",
  hvacDesc: "Triez la ruée des pannes de chauffage sans manquer un rendez-vous.",
  landscapers: "Paysagistes",
  landscapersDesc: "Codes de barrière, reports et demandes supplémentaires dans un seul fil.",
  cleaners: "Entreprises de ménage",
  cleanersDesc: "Notes d'accès, confirmations et reports.",
  salons: "Salons",
  salonsDesc: "Confirmations, listes d'attente comblées et moins de rendez-vous manqués.",
  contractors: "Entrepreneurs",
  contractorsDesc: "Les changements et les décisions, par écrit, au dossier.",

  compareHeymarket: "Loonext vs Heymarket",
  compareHeymarketDesc: "Un prix fixe pour toute l'équipe contre 49 $ US par personne.",
  compareQuo: "Loonext vs Quo",
  compareQuoDesc: "Le prix fixe bat le prix par personne, textos inclus.",

  pricing: "Tarifs",
  pricingDesc: "Un seul prix fixe par mois pour toute l'équipe.",
  contact: "Nous joindre",
  contactDesc: "Des questions avant de commencer ? Écrivez-nous, sans équipe de vente.",

  ctaPrimary: "Obtenez votre numéro",
  ctaSecondary: "Voir les tarifs",
  countryLabel: "Où sont vos clients?",
  countryUS: "États-Unis",
  countryUSShort: "É.-U.",
  countryCanada: "Canada",
  menuTitle: "Menu de navigation",
  mobileDescription: "Découvrez le produit, les tarifs, les métiers et les comparatifs.",

  skipToContent: "Passer au contenu",
  ariaPrimary: "Principale",
  homeAria: "Accueil Loonext",
  openMenu: "Ouvrir le menu",
  closeMenu: "Fermer le menu",
  logIn: "Connexion",
};

const NAV_COPY = {
  en: navEn,
  "fr-CA": navFr,
} as const;

export type NavCopyLocale = keyof typeof NAV_COPY;
export type NavCopy = typeof navEn | typeof navFr;

/** The nav's words for one locale. */
export function navCopy(locale: NavCopyLocale = "en"): NavCopy {
  return NAV_COPY[locale] ?? navEn;
}
