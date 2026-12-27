import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const legalSubprocessorsEn = {
  metaTitle: "Sub-processors",
  metaDescription:
    "The third-party vendors Loonext uses to run the service, what each one processes, and the region it operates in, from the SMS carrier to payments, hosting, email, and analytics.",
  title: "Sub-processors",
  breadcrumbLabel: "Sub-processors",
  lastUpdated: "December 27, 2026",
  summary:
    "{vendorCount} vendors process data on our behalf so Loonext can run, from the SMS carrier to payments, hosting, email, and analytics. Each is limited to what its job requires, and message content stays out of our error and analytics tools. {featureCount} features send message content or voicemail audio to an AI model, and they are named in full below. The database is in the United States, and stored files are in eastern North America. AI inference runs on Cloudflare's global network and cannot be confined to a country. When this list changes, this page and the date above change with it.",
  sectionList: "Current sub-processors",
  sectionAi: "AI features",
  sectionChanges: "Changes",
  sectionContact: "Contact",
  columnVendor: "Vendor",
  columnPurpose: "What it does",
  columnData: "Data it touches",
  columnRegion: "Region",
  telnyxPurpose: "SMS/MMS, voice calls, phone numbers, caller ID and 10DLC registration",
  telnyxData:
    "Message content, contact phone numbers, call and voicemail recordings, caller ID and business registration details",
  telnyxRegion: "United States",
  stripePurpose: "Subscription payments, tax calculation, billing portal",
  stripeData:
    "Billing contact, subscription and payment identifiers, tax location",
  stripeRegion: "United States",
  supabasePurpose: "Database, sign-in, and file storage, until our move to Amazon and Cloudflare is finished",
  supabaseData: "All account, contact, and message data; MMS attachments",
  supabaseRegion: "United States. AWS us-east-1",
  cloudflareNote: "including Workers AI",
  cloudflarePurpose:
    "Application hosting, file storage, CDN, network security, and AI features",
  cloudflareData:
    "Request metadata (IP, headers); attachments, photos, and voicemail recordings; message content and voicemail audio sent to Workers AI for the features listed below",
  cloudflareRegion:
    "Global edge network. Stored files are kept in eastern North America. AI inference is not confined to any one country (see below)",
  amazonPurpose: "Database, sign-in, and transactional email",
  amazonData: "All account, contact, and message data; recipient email address and email content",
  amazonRegion: "United States. AWS us-east-2",
  resendPurpose: "Transactional email, including sign-in codes",
  resendData: "Recipient email address and email content",
  resendRegion: "United States",
  firebaseNote: "Firebase Cloud Messaging",
  firebasePurpose: "Push notifications to the Android and iPhone apps",
  firebaseData:
    "Device push tokens; the notification preview, which contains the sender name and a short message excerpt",
  firebaseRegion:
    "United States. Relayed on to Apple's push service for iPhones",
  posthogPurpose: "Product analytics (events only) and error monitoring",
  posthogData:
    "Event names, counts, and UUIDs, no message content; cookieless on marketing pages. Error and crash diagnostics from the website, the API and the Android and iPhone apps, with PII scrubbed: no message bodies, names, email addresses or phone numbers",
  posthogRegion: "United States",
  openStreetMap: "On the web and Android, maps load tiles from the OpenStreetMap Foundation. Automatic lookup of saved street addresses is paused.",
  listNote:
    "The database is in the United States (AWS `us-east-2`), and stored files are in eastern North America (Cloudflare). We keep message content out of PostHog by design, see our {security} and {privacy}.",
  securityLink: "security page",
  privacyLink: "privacy policy",
  aiIntro:
    "{featureCount} features send content to an AI model. All of them run on Cloudflare Workers AI, inside the same Cloudflare account and network boundary as the rest of the application, which is why Cloudflare appears once above rather than twice. What each one sends, and the model that receives it:",
  columnFeature: "Feature",
  columnSends: "What it sends",
  columnModel: "Model",
  columnDefault: "On by default",
  yes: "Yes",
  no: "No",
  modelVendorPrefix: "Models by publisher:",
  modelVendorAfter:
    "They run on Cloudflare's infrastructure under Cloudflare's terms; we do not send your data to those companies directly. We name them because who wrote the model is something you would reasonably want to know before a customer's voicemail is transcribed by it.",
  whereLabel: "Where this happens.",
  whereAfter:
    "Everything else on the list above stays where its row says: the database and its backups are in the United States, and stored files are in eastern North America. {source} is the source, read {verifiedDate}.",
  sourceLink: "Cloudflare's compatibility list",
  verifiedDate: "2026-07-30",
  trainingBefore: "On training, Cloudflare's published Workers AI policy states:",
  trainingAfter:
    "We do not use message content or voicemail audio to train anything either. Transcripts and drafts are stored in your workspace like any other message data, and are deleted with it.",
  trainingGloss: "",
  aiControls:
    "Every one of these features can be turned off for your whole workspace in Settings, and each has a monthly ceiling.",
  changes:
    "If we add or replace a sub-processor, we'll update this page and the date above. This list is the authoritative record of who processes data for Loonext.",
  contact:
    "Questions about our sub-processors or data handling? Email {privacyEmail}.",
} as const;

export const legalSubprocessorsFr: Translated<typeof legalSubprocessorsEn> = {
  metaTitle: "Sous-traitants",
  metaDescription:
    "Les fournisseurs tiers que Loonext utilise pour exploiter le service, les données que chacun traite et la région où il exerce ses activités, du transport des textos aux paiements, à l'hébergement, au courriel et aux analyses.",
  title: "Sous-traitants",
  breadcrumbLabel: "Sous-traitants",
  lastUpdated: "27 décembre 2026",
  summary:
    "{vendorCount} fournisseurs traitent des données en notre nom pour faire fonctionner Loonext, du transport des textos aux paiements, à l'hébergement, au courriel et aux analyses. Chacun est limité à ce que son travail exige, et le contenu des messages reste hors de nos outils d'erreurs et d'analyse. {featureCount} fonctions envoient du contenu de message ou de l'audio de messagerie vocale à un modèle d'IA; elles sont toutes nommées ci-dessous. La base de données est aux États-Unis et les fichiers stockés sont dans l'est de l'Amérique du Nord. L'inférence de l'IA s'exécute sur le réseau mondial de Cloudflare et ne peut pas être confinée à un pays. Lorsque cette liste change, cette page et la date ci-dessus changent aussi.",
  sectionList: "Sous-traitants actuels",
  sectionAi: "Fonctions d'IA",
  sectionChanges: "Modifications",
  sectionContact: "Nous joindre",
  columnVendor: "Fournisseur",
  columnPurpose: "Ce qu'il fait",
  columnData: "Données traitées",
  columnRegion: "Région",
  telnyxPurpose: "Transport des SMS et MMS, appels, numéros de téléphone, identification de l’appelant et inscription 10DLC",
  telnyxData:
    "Contenu des messages, numéros de téléphone des contacts, enregistrements d’appels et de messagerie vocale, identification de l’appelant et renseignements d’inscription de l’entreprise",
  telnyxRegion: "États-Unis",
  stripePurpose: "Paiements d'abonnement, calcul des taxes et portail de facturation",
  stripeData:
    "Coordonnées de facturation, identifiants d'abonnement et de paiement, et lieu fiscal",
  stripeRegion: "États-Unis",
  supabasePurpose: "Base de données, connexion et stockage de fichiers, jusqu'à la fin de notre passage à Amazon et à Cloudflare",
  supabaseData:
    "Toutes les données de compte, de contact et de message; pièces jointes MMS",
  supabaseRegion: "États-Unis. AWS us-east-1",
  cloudflareNote: "y compris Workers AI",
  cloudflarePurpose:
    "Hébergement de l'application, stockage de fichiers, réseau de diffusion, sécurité réseau et fonctions d'IA",
  cloudflareData:
    "Métadonnées des requêtes (adresse IP et en-têtes); pièces jointes, photos et messages vocaux; contenu des messages et audio de messagerie vocale envoyés à Workers AI pour les fonctions ci-dessous",
  cloudflareRegion:
    "Réseau périphérique mondial. Les fichiers stockés sont dans l'est de l'Amérique du Nord. L'inférence de l'IA n'est confinée à aucun pays (voir ci-dessous)",
  amazonPurpose: "Base de données, connexion et courriels transactionnels",
  amazonData: "Toutes les données de compte, de contact et de message; adresse du destinataire et contenu du courriel",
  amazonRegion: "États-Unis. AWS us-east-2",
  resendPurpose: "Courriels transactionnels, y compris les codes de connexion",
  resendData: "Adresse du destinataire et contenu du courriel",
  resendRegion: "États-Unis",
  firebaseNote: "Firebase Cloud Messaging",
  firebasePurpose: "Notifications poussées vers les applications Android et iPhone",
  firebaseData:
    "Jetons de notification des appareils; aperçu de la notification contenant le nom de l'expéditeur et un court extrait du message",
  firebaseRegion:
    "États-Unis. Transmis au service de notifications poussées d'Apple pour les iPhone",
  posthogPurpose: "Analyse du produit (seulement des événements) et surveillance des erreurs",
  posthogData:
    "Noms d'événements, quantités et UUID, sans contenu de message; sans témoins sur les pages publiques. Diagnostics d'erreur et de plantage du site Web, de l'API et des applications Android et iPhone, dont les renseignements personnels ont été retirés : sans corps de message, nom, adresse courriel ni numéro de téléphone",
  posthogRegion: "États-Unis",
  openStreetMap: "Sur le Web et Android, les cartes chargent des tuiles de l’OpenStreetMap Foundation. La recherche automatique d’adresses postales enregistrées est suspendue.",
  listNote:
    "La base de données est aux États-Unis (AWS `us-east-2`) et les fichiers stockés sont dans l'est de l'Amérique du Nord (Cloudflare). Nous gardons volontairement le contenu des messages hors de PostHog; consultez notre {security} et notre {privacy}.",
  securityLink: "page sur la sécurité",
  privacyLink: "politique de confidentialité",
  aiIntro:
    "{featureCount} fonctions envoient du contenu à un modèle d'IA. Elles s'exécutent toutes sur Cloudflare Workers AI, dans le même compte Cloudflare et la même limite réseau que le reste de l'application; Cloudflare figure donc une seule fois ci-dessus. Voici ce que chaque fonction envoie et le modèle qui le reçoit :",
  columnFeature: "Fonction",
  columnSends: "Ce qu'elle envoie",
  columnModel: "Modèle",
  columnDefault: "Activée par défaut",
  yes: "Oui",
  no: "Non",
  modelVendorPrefix: "Modèles par éditeur :",
  modelVendorAfter:
    "Ces modèles s'exécutent sur l'infrastructure de Cloudflare selon ses conditions; nous n'envoyons pas directement vos données aux entreprises qui les ont publiés. Nous les nommons parce qu'il est raisonnable de vouloir savoir qui a créé le modèle avant qu'il transcrive la messagerie vocale d'un client.",
  whereLabel: "Où cela se produit.",
  whereAfter:
    "Tout le reste de la liste demeure dans la région indiquée à sa ligne : la base de données et ses sauvegardes sont aux États-Unis, et les fichiers stockés sont dans l'est de l'Amérique du Nord. La {source} est notre source, consultée le {verifiedDate}.",
  sourceLink: "liste de compatibilité de Cloudflare",
  verifiedDate: "30 juillet 2026",
  trainingBefore:
    "Concernant l'entraînement, la politique publiée de Cloudflare sur Workers AI affirme, en anglais :",
  trainingAfter:
    "Nous n'utilisons pas non plus le contenu des messages ni l'audio de messagerie vocale pour entraîner quoi que ce soit. Les transcriptions et les brouillons sont conservés dans votre espace de travail comme les autres données de message, puis supprimés avec lui.",
  trainingGloss:
    "En français : Cloudflare n'utilise pas le contenu de ses clients pour entraîner les modèles offerts dans Workers AI ni pour améliorer ses services ou ceux de tiers.",
  aiControls:
    "Chacune de ces fonctions peut être désactivée pour tout votre espace de travail dans Paramètres, et chacune possède un plafond mensuel.",
  changes:
    "Si nous ajoutons ou remplaçons un sous-traitant, nous mettrons à jour cette page et la date ci-dessus. Cette liste est le registre officiel des organisations qui traitent des données pour Loonext.",
  contact:
    "Des questions sur nos sous-traitants ou le traitement des données? Écrivez à {privacyEmail}.",
};

const COPY = { en: legalSubprocessorsEn, "fr-CA": legalSubprocessorsFr } as const;

export function legalSubprocessorsCopy(locale: MarketingLocale = "en") {
  return COPY[locale] ?? legalSubprocessorsEn;
}
