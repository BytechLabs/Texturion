/**
 * #228 — the words the customer list says, in both languages.
 *
 * One file per surface so the extraction can run in parallel without every
 * change colliding in one catalogue, and so a translator working through a
 * screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape: a key added to one and forgotten in the
 * other fails `tsc`. That is the whole reason this is TypeScript rather than
 * the JSON a library would want — a missing key in a JSON message file is a
 * runtime fallback nobody sees until a French reader does.
 *
 * ## What is NOT translated here, on purpose
 *
 * `STOP` and `START` are carrier keywords: a customer texts those exact five
 * and four letters and a carrier matches on them, so a French reader is told to
 * text `START`, not `DÉBUT`. The same goes for the product names (Loonext,
 * Stripe) and the file formats (CSV, vCard) — a person looking for the .vcf
 * their phone exported is looking for a .vcf.
 *
 * The do-not-text FLAG SPELLINGS (`true`, `yes`, `y`, `1`, `x`) are interpolated
 * rather than written into a sentence for the same reason: they are what
 * `readContactFlag` matches in somebody's spreadsheet, and a translated `oui`
 * would be a promise the reader cannot keep.
 *
 */
import type { Translated } from "../translated";

export const contactsEn = {
  // ── The context panel: who this is ──────────────────────────────────────
  contactLoadFailed: "Couldn't load this contact.",
  contactNameLabel: "Contact name",
  addName: "Add a name",
  contactAddressLabel: "Contact address",
  addAddress: "Add an address",
  copyNumber: "Copy number",
  numberCopied: "Number copied",
  openContact: "Open contact",
  /** #717: the panel's sections. */
  detailsGroup: "Details",
  preferencesGroup: "Preferences",
  /** An inline field's accessible name: what it is, then what it says. */
  fieldValueAria: "{label}: {value}",
  notesPlaceholder: "Notes about this customer…",
  notesLabel: "Contact notes",
  saveNameFailed: "Couldn't save the name. Try again.",
  saveAddressFailed: "Couldn't save the address. Try again.",
  saveNotesFailed: "Couldn't save notes. Try again.",

  // ── Consent ─────────────────────────────────────────────────────────────
  consentGroup: "Consent",
  consentTextedFirst: "Texted you first",
  consentTextedFirstOn: "Texted you first, {date}",
  consentCalledFirst: "Called you first",
  consentCalledFirstOn: "Called you first, {date}",
  consentRecordedBy: "Consent recorded by {name}",
  consentRecordedByOn: "Consent recorded by {name}, {date}",
  consentNone: "No consent recorded yet",
  aTeammate: "a teammate",
  optedOut: "Opted out",
  carrierOptOutNote:
    "They texted STOP, so their carrier is blocking your texts. Only they can " +
    "undo it, by texting START to your number.",
  markOptedIn: "Mark opted in again",
  working: "Working…",
  optedInAgain: "Marked opted in again.",
  optOutUpdateFailed: "Couldn't update opt-out.",
  optOutAction: "Opt out this contact",
  optOutTitle: "Opt out {name}?",
  optOutConfirmBody:
    "They won't receive texts from you anymore. Use this when a customer asks " +
    "to stop hearing from you in any words.",
  optingOut: "Opting out…",
  optOut: "Opt out",
  contactOptedOut: "Contact opted out.",
  optOutFailed: "Couldn't opt out the contact.",

  // ── The language this customer hears from us in ─────────────────────────
  languageGroup: "Language of automatic texts",
  sameAsWorkspace: "Workspace default",
  sameAsWorkspaceNamed: "Workspace default ({language})",
  languageSaved: "Language saved.",
  languageBackToWorkspace: "Back to the workspace language.",
  languageSaveFailed: "Couldn't save the language. Try again.",

  // ── The conversation's task checklist ───────────────────────────────────
  tasksGroup: "Tasks",
  tasksLoadFailed: "Couldn't load tasks for this conversation.",
  tasksEmpty:
    "No tasks yet. Add one with New task, or promote a message from its {menu} menu.",
  taskFilesTitle: "Open the task to see its files",
  fileOnTask: "file on this task",
  filesOnTask: "files on this task",
  markDone: "Mark done",
  markNotDone: "Mark not done",
  taskMarkedDone: "Task marked done",
  taskUpdateFailed: "Couldn't update this task. Try again.",

  // ── Where this customer came from ───────────────────────────────────────
  leadSourceGroup: "Where they came from",
  sourceFromLine: "the number they called",
  sourceSaidSo: "somebody said so",
  /** #726: the source's own value while nobody has asked. */
  sourceNotAsked: "Not asked yet. Ask them how they heard about you.",
  addLeadSource: "Add a source",
  dontKnow: "Don't know",
  leadSourceSaveFailed: "That could not be saved.",

  // ── Tags ────────────────────────────────────────────────────────────────
  tagsGroup: "Tags",
  addTag: "Add a tag",
  tagChip: "Tag",
  tagSearchPlaceholder: "Find or create a tag…",
  removeTag: "Remove tag {name}",
  typeToCreateTag: "Type to create a tag.",
  typeToFindTag: "Type to find a tag.",
  noTagAskAdmin: "No tag by that name. Ask an admin to add it.",
  didYouMean: "Did you mean “{name}”?",
  createTag: "Create “{name}”",
  tagRemoveFailed: "Couldn't remove the tag.",
  tagAddFailed: "Couldn't add the tag.",
  tagCreateFailed: "Couldn't create the tag.",

  // ── Prior conversations with this contact ───────────────────────────────
  conversationsGroup: "Conversations",
  priorConversationsFailed: "Couldn't load prior conversations.",
  noPriorConversations: "No other conversations with this contact.",

  // ── Field names, shared by the forms and the tables that show them ──────
  fieldLabel: "Label",
  fieldName: "Name",
  fieldNumber: "Number",
  fieldPhone: "Phone",
  fieldAddress: "Address",
  fieldNotes: "Notes",
  add: "Add",
  done: "Done",
  loading: "Loading…",
  yes: "Yes",
  no: "No",
  notSet: "Not set",
  notAsked: "Not asked",

  // ── The other addresses this customer has ───────────────────────────────
  addressPrimary: "Where the van goes",
  addressMakePrimary: "Make it the main one",
  addressLabelPlaceholder: "Unit 4, Billing, the rooftop…",
  addressPlaceholder: "Where the work is",
  addressAddAnother: "Add another address",
  addressRemove: "Remove {address}",
  addressAddFailed: "Couldn't add that address.",

  // ── The other numbers this customer answers ─────────────────────────────
  phoneLabelPlaceholder: "Landline, the wife, the shop…",
  phonePlaceholder: "Another number they answer",
  phoneAddLabel: "Add another number",
  phoneMatchNote:
    "Texts and calls from this number will show up under this customer, in " +
    "their own conversation.",
  phoneRemove: "Remove {number}",
  phoneMakeMain: "Make main number",
  phoneOptedOut: "Opted out of texts",
  phoneMain: "Main number",
  phoneAddFailed: "Couldn't add that number.",

  // ── The workspace's own fields, filled in on a contact ──────────────────
  customFieldSaveFailed: "Couldn't save {label}.",

  // ── Narrowing the list to one answer ────────────────────────────────────
  filterEveryone: "Everyone",

  // ── The contacts table ──────────────────────────────────────────────────
  searchPlaceholder: "Name, number or address",
  select: "Select",
  sortBy: "Sort by",
  sortName: "Name",
  sortRecent: "Recent activity",
  sortAdded: "Recently added",
  searchLabel: "Search contacts",
  loadingContacts: "Loading contacts",
  noMatchesFor: "No matches for \"{query}\"",
  filteredEmptyTitle: "Nobody matches that yet",
  emptyTitle: "Everyone who texts your number is added here.",
  fieldLastActivity: "Last activity",
  noTextingActivity: "No texting activity yet",
  loadMore: "Load more",

  // ── The contacts toolbar ────────────────────────────────────────────────
  newContact: "New contact",
  exporting: "Exporting…",
  exportAction: "Export",
  importContacts: "Import contacts",
  importFromPhone: "Choose from this phone",
  exportFailed: "The export didn't go through. Try again.",

  // ── Adding one contact by hand ──────────────────────────────────────────
  optional: "Optional",
  adding: "Adding…",
  addContact: "Add contact",
  contactAdded: "Contact added",
  contactUpdated: "Updated {name}",
  phoneInvalid: "Enter a 10-digit US or Canada number.",
  addContactFailed: "Couldn't add that contact. Try again.",

  // ── Duplicates, and merging them ────────────────────────────────────────
  merge: "Merge",
  isHereTwice: "{name} is here twice",
  twoLookLikeOne: "Two contacts look like one person",
  twoNumbers: "{first} and {second}",
  showMorePairs: "Show {count} more",
  mergeKeepWhich: "Which one do you want to keep?",
  lastActiveWhen: "Last active {when}",
  mergeEverythingMoves: "Everything moves to the one you keep. Both numbers keep working.",
  merging: "Merging…",
  mergedOptedOut:
    "Merged. This customer is opted out, so nothing sends to either number.",
  merged: "Merged.",
  mergeFailed: "Couldn't merge those. Try again in a moment.",

  // ── Undoing a merge ─────────────────────────────────────────────────────
  mergedFromLine: "Merged from {name} ({date})",
  unmergeAction: "Unmerge",
  unmergeTitle: "Unmerge {name}?",
  unmergeBody:
    "{name} comes back as its own customer, with its own number. Their " +
    "conversations stay under this contact, because there is no telling which " +
    "conversation came from which record. If either number was opted out, it stays " +
    "opted out.",
  unmergeConfirm: "Unmerge",
  unmerging: "Unmerging…",
  unmerged: "Unmerged. {name} is its own customer again.",
  unmergeFailed: "Couldn't unmerge. Try again in a moment.",
  mergedUndone: "Merge undone.",

  // ── Tags on a customer ──────────────────────────────────────────────────
  contactTagsCard: "Tags",
  tagFilterLabel: "Filter by tag",
  tagFilteredEmptyTitle: "No customers carry that tag",

  // ── Acting on several customers ─────────────────────────────────────────
  selectContact: "Select {name}",
  bulkTags: "Tags",
  bulkNoTags: "No tags yet. Add one from a customer's page first.",
  bulkExport: "Export",
  bulkMerge: "Merge",
  bulkDelete: "Delete",
  bulkTagged: "Tagged {count} with {tag}.",
  bulkUntagged: "Removed {tag} from {count}.",
  bulkNothingChanged: "Nothing to change. They already match.",
  bulkSomeMissing: "{count} couldn't be found and were skipped.",
  bulkFailed: "Couldn't update those customers. Try again.",
  bulkDeleteTitle: "Delete {count} customers?",
  bulkDeleteBody:
    "They disappear from your contact list. Conversations and messages stay, " +
    "and a customer comes back automatically if they text you again.",
  bulkDeleteConfirm: "Delete {count}",
  bulkDeleted: "{count} customers moved to Trash",

  // ── This customer's history, as a document ──────────────────────────────
  exportHistoryAction: "Export texts and calls",
  exportHistoryNote: "Saves your texts, photos and calls with them as one page you can print or send.",
  exportHistoryNoteOwnerTold:
    "Saves your texts, photos and calls with them as one page you can print or send. " +
    "The owner gets an email about it.",
  exportPeriod: "Which texts and calls",
  exportAll: "All of them",
  exportDates: "Choose dates",
  exportFrom: "From",
  exportTo: "To",
  exportStart: "Export",

  // ── The call history on the contact page ────────────────────────────────
  callHistory: "Call history",
  callHistoryLoading: "Loading call history",
  callsLoadFailed: "Couldn't load their calls.",
  callsLoadFailedDetail: "Check your connection and try again.",
  noCallsYet: "No calls with this contact yet.",
  noCallsYetDetail: "Calls between you and this customer will show up here.",
  showMore: "Show more",

  // ── The whole relationship, in one stream ───────────────────────────────
  historyLoading: "Loading their history",
  historyLoadFailed: "Couldn't load their history.",
  historyLoadFailedDetail: "Try again in a moment.",
  historyEmpty: "Nothing yet.",
  historyEmptyDetail:
    "Texts, calls and tasks for this customer will collect here.",
  jumpToDate: "Jump to a date in this history",
  showEarlier: "Show earlier",
  timelineJob: "Task",
  timelineCallAnsweredBy: "Call answered by {name}",
  timelineCallAnswered: "Call answered",
  timelineVoicemail: "Voicemail",
  timelineMissedCall: "Missed call",
  timelineConversation: "Conversation",
  timelineDone: "Done",
  timelineDue: "Due {date}",
  timelineOpen: "Open",
  timelineTalkedFor: "Talked for {duration}",
  timelineNoAnswer: "No answer",
  timelineClosed: "Closed",

  // ── The question every bulk-import door has to ask ──────────────────────
  consentLabelFile: "Everyone in this file agreed to be texted by this business.",
  consentLabelPicked: "Everyone I pick agreed to be texted by this business.",
  consentFactNoTexts: "Importing texts nobody.",
  consentFactStop: "Anyone who has replied STOP stays blocked.",
  consentFactExisting:
    "Contacts who already have a consent record keep the one they have.",

  // ── The rows an import brought in but could not attest for ──────────────
  staysOptedOutOne: "1 stays opted out",
  staysOptedOutMany: "{count} stay opted out",
  askedToStop: "They asked you to stop texting them.",
  andMore: "…and {count} more.",
  importAddedOne: "1 added",
  importAddedMany: "{count} added",
  importUpdated: "{count} updated",
  importNobody: "Nobody was added",
  importLeftOut: "Left out",
  importLeftOutOne: "Left out",
  importRow: "Row {row}",
  importCard: "Card {row}",
  reasonNoNumber: "No phone number",
  reasonBadNumber: "{number} isn't a US or Canada number",
  reasonRepeated: "Same number as another one in the file",
  importLimit: "A CSV or vCard file, up to {count} people.",
  importChooseFile: "Choose a file",
  importTooBig: "That file is over {size} MB. Split it and import in parts.",
  importTooMany: "That's over {count} people. Split the file and import in parts.",
  importUnreadable: "Couldn't read that file. Choose a CSV or a vCard (.vcf).",
  notRecognised: "Not recognised",

  // ── The shared import summary ───────────────────────────────────────────
  replaceExistingDetails: "Replace existing details",
  vcardImportDetail: "Import this detail",
  importDetailWarnings: "Details that could not be imported",
  importFailed: "The import didn't go through. Try again.",

  // ── Importing from the phone's own address book ─────────────────────────
  pickerUnavailable: "Picking from your phone isn't available on this device.",
  pickerNoNumbers: "Nobody you picked has a phone number.",
  importing: "Importing…",

  // ── Importing a vCard ───────────────────────────────────────────────────
  vcardCardsTitle: "What's on these cards?",
  vcardPropertyQuestion: "What is {property}?",
  vcardSkipIt: "Skip it",
  vcardTypeOf: "{name} type",
  vcardPartOf: "{name} ({part})",
  vcardNote: "Note",
  vcardCategory: "Category",
  vcardBirthday: "Birthday",
  vcardAnniversary: "Anniversary",
  vcardWebsite: "Website",
  vcardPhoto: "Photo",
  vcardLogo: "Logo",
  vcardNickname: "Nickname",
  vcardPosition: "Position",
  vcardRole: "Role",
  vcardGender: "Gender",
  vcardLanguage: "Language",
  vcardTimeZone: "Time zone",
  vcardLocation: "Location",
  vcardHeading: "Heading",
  vcardRelated: "Related person",
  vcardSocial: "Social profile",
  vcardChat: "Chat account",
  vcardMadeBy: "Made by",
  vcardLastChanged: "Last changed",
  vcardCardId: "Card ID",

  // ── Importing a CSV ─────────────────────────────────────────────────────
  answerPhone: "Phone number",
  answerName: "Full name",
  answerFirstName: "First name",
  answerLastName: "Last name",
  answerAddress: "Address",
  answerNotes: "Notes",
  answerOtherPhone: "Other phone numbers",
  answerEmail: "Email",
  answerBusinessName: "Business name",
  answerTags: "Tags",
  answerCustomFields: "Custom fields",
  answerOptedOut: "Do not text",
  chooseWhatThisIs: "Choose",
  columnNoHeader: "Column {number} (no header)",
  columnQuoted: "“{header}”",
  columnAllBlank: "Blank on every row",
  columnQuestion: "What is {column}?",
  csvNeedsHeader: "That file needs a header row and at least one contact.",
  csvColumnsTitle: "What's in your columns?",
  columnsConflict: "{columns} are both set to {answer}. Change one of them.",
  columnUnreadable:
    "{column} says {values}. Write {trueValues} for the people to block and {falseValues} or nothing for the rest, or choose something else for it.",
  skipTheRest: "Skip the rest",
  joinAnd: " and ",
  doNotTextNote: "Rows marked yes or x are never texted. No or a blank changes nothing.",
  doNotTextCards: "Everyone whose card has this is never texted, whatever it says.",
  previewAction: "Preview import",
  gateAnswerEvery: "Choose something for every row to continue.",
  gatePhone: "Set one column to Phone number to continue.",
  previewTitle: "Check before importing",
  previewCounts: "{count} to import",
  previewCountsSkippedOne: "{count} to import, 1 left out",
  previewCountsSkipped: "{count} to import, {skipped} left out",
  importCount: "Import {count} contacts",
  importCountOne: "Import 1 contact",
  downloadLeftOut: "Download the ones left out",
} as const;

/**
 * Quebec French, vouvoiement throughout, accents spelled normally — see
 * `catalog.ts` for why the GSM-7 restriction that governs the automated SMS
 * bodies does not reach a web page.
 *
 * A normal space before `:`, `?`, `!` and `;`, and inside `«  »`.
 */
export const contactsFr: Translated<typeof contactsEn> = {
  // ── La fiche du client ──────────────────────────────────────────────────
  contactLoadFailed: "Impossible de charger ce client.",
  contactNameLabel: "Nom du client",
  addName: "Ajouter un nom",
  contactAddressLabel: "Adresse du client",
  addAddress: "Ajouter une adresse",
  copyNumber: "Copier le numéro",
  numberCopied: "Numéro copié",
  openContact: "Ouvrir la fiche",
  detailsGroup: "Détails",
  preferencesGroup: "Préférences",
  fieldValueAria: "{label} : {value}",
  notesPlaceholder: "Notes sur ce client…",
  notesLabel: "Notes sur le client",
  saveNameFailed: "Impossible d'enregistrer le nom. Réessayez.",
  saveAddressFailed: "Impossible d'enregistrer l'adresse. Réessayez.",
  saveNotesFailed: "Impossible d'enregistrer les notes. Réessayez.",

  // ── Consentement ────────────────────────────────────────────────────────
  consentGroup: "Consentement",
  consentTextedFirst: "Vous a écrit en premier",
  consentTextedFirstOn: "Vous a écrit en premier, {date}",
  consentCalledFirst: "Vous a appelé en premier",
  consentCalledFirstOn: "Vous a appelé en premier, {date}",
  consentRecordedBy: "Consentement enregistré par {name}",
  consentRecordedByOn: "Consentement enregistré par {name}, {date}",
  consentNone: "Aucun consentement enregistré",
  aTeammate: "un membre de l'équipe",
  optedOut: "Désabonné",
  carrierOptOutNote:
    "Ce client a texté STOP : son fournisseur bloque donc vos textos. Lui seul " +
    "peut annuler ce blocage, en textant START à votre numéro.",
  markOptedIn: "Réactiver les envois",
  working: "En cours…",
  optedInAgain: "Envois réactivés.",
  optOutUpdateFailed: "Impossible de modifier le désabonnement.",
  optOutAction: "Désabonner ce client",
  optOutTitle: "Désabonner {name} ?",
  optOutConfirmBody:
    "Ce client ne recevra plus vos textos. Utilisez cette option quand un " +
    "client demande, dans ses mots à lui, de ne plus être contacté.",
  optingOut: "Désabonnement…",
  optOut: "Désabonner",
  contactOptedOut: "Client désabonné.",
  optOutFailed: "Impossible de désabonner ce client.",

  // ── La langue dans laquelle ce client nous lit ──────────────────────────
  languageGroup: "Langue des textos automatiques",
  sameAsWorkspace: "Langue de l'espace de travail",
  sameAsWorkspaceNamed: "Langue de l'espace de travail ({language})",
  languageSaved: "Langue enregistrée.",
  languageBackToWorkspace: "Retour à la langue de l'espace de travail.",
  languageSaveFailed: "Impossible d'enregistrer la langue. Réessayez.",

  // ── Les tâches de la conversation ───────────────────────────────────────
  tasksGroup: "Tâches",
  tasksLoadFailed: "Impossible de charger les tâches de cette conversation.",
  tasksEmpty:
    "Aucune tâche. Ajoutez-en une avec Nouvelle tâche, ou transformez un " +
    "message en tâche depuis son menu {menu}.",
  taskFilesTitle: "Ouvrir la tâche pour voir ses fichiers",
  fileOnTask: "fichier sur cette tâche",
  filesOnTask: "fichiers sur cette tâche",
  markDone: "Marquer comme faite",
  markNotDone: "Marquer comme non faite",
  taskMarkedDone: "Tâche marquée comme faite",
  taskUpdateFailed: "Impossible de modifier cette tâche. Réessayez.",

  // ── D'où vient ce client ────────────────────────────────────────────────
  leadSourceGroup: "D'où il vient",
  sourceFromLine: "la ligne composée",
  sourceSaidSo: "quelqu'un l'a indiqué",
  sourceNotAsked: "Pas encore demandé. Demandez-lui comment il vous a connu.",
  addLeadSource: "Ajouter une source",
  dontKnow: "Je ne sais pas",
  leadSourceSaveFailed: "Impossible d'enregistrer.",

  // ── Étiquettes ──────────────────────────────────────────────────────────
  tagsGroup: "Étiquettes",
  addTag: "Ajouter une étiquette",
  tagChip: "Étiquette",
  tagSearchPlaceholder: "Trouver ou créer une étiquette…",
  removeTag: "Retirer l'étiquette {name}",
  typeToCreateTag: "Écrivez pour créer une étiquette.",
  typeToFindTag: "Écrivez pour trouver une étiquette.",
  noTagAskAdmin:
    "Aucune étiquette de ce nom. Demandez à un administrateur de l'ajouter.",
  didYouMean: "Vouliez-vous dire « {name} » ?",
  createTag: "Créer « {name} »",
  tagRemoveFailed: "Impossible de retirer l'étiquette.",
  tagAddFailed: "Impossible d'ajouter l'étiquette.",
  tagCreateFailed: "Impossible de créer l'étiquette.",

  // ── Les conversations précédentes ───────────────────────────────────────
  conversationsGroup: "Conversations",
  priorConversationsFailed:
    "Impossible de charger les conversations précédentes.",
  noPriorConversations: "Aucune autre conversation avec ce client.",

  // ── Noms de champs, partagés par les formulaires et les tableaux ────────
  fieldLabel: "Libellé",
  fieldName: "Nom",
  fieldNumber: "Numéro",
  fieldPhone: "Téléphone",
  fieldAddress: "Adresse",
  fieldNotes: "Notes",
  add: "Ajouter",
  done: "Terminé",
  loading: "Chargement…",
  yes: "Oui",
  no: "Non",
  notSet: "Non renseigné",
  notAsked: "Pas demandé",

  // ── Les autres adresses de ce client ────────────────────────────────────
  addressPrimary: "Où le camion se rend",
  addressMakePrimary: "En faire l'adresse principale",
  addressLabelPlaceholder: "Unité 4, Facturation, le toit…",
  addressPlaceholder: "Où se fait le travail",
  addressAddAnother: "Ajouter une autre adresse",
  addressRemove: "Retirer {address}",
  addressAddFailed: "Impossible d'ajouter cette adresse.",

  // ── Les autres numéros auxquels ce client répond ────────────────────────
  phoneLabelPlaceholder: "Fixe, la conjointe, l'atelier…",
  phonePlaceholder: "Un autre numéro auquel il répond",
  phoneAddLabel: "Ajouter un autre numéro",
  phoneMatchNote:
    "Les textos et les appels provenant de ce numéro apparaîtront sous ce " +
    "client, dans sa propre conversation.",
  phoneRemove: "Retirer {number}",
  phoneMakeMain: "Définir comme numéro principal",
  phoneOptedOut: "Désabonné des textos",
  phoneMain: "Numéro principal",
  phoneAddFailed: "Impossible d'ajouter ce numéro.",

  // ── Les champs propres à l'espace de travail ────────────────────────────
  customFieldSaveFailed: "Impossible d'enregistrer {label}.",

  // ── Restreindre la liste à une seule réponse ────────────────────────────
  filterEveryone: "Tout le monde",

  // ── Le tableau des clients ──────────────────────────────────────────────
  searchPlaceholder: "Nom, numéro ou adresse",
  select: "Sélectionner",
  sortBy: "Trier par",
  sortName: "Nom",
  sortRecent: "Activité récente",
  sortAdded: "Ajouts récents",
  searchLabel: "Chercher des clients",
  loadingContacts: "Chargement des clients",
  noMatchesFor: "Aucun résultat pour « {query} »",
  filteredEmptyTitle: "Personne ne correspond pour l'instant",
  emptyTitle: "Toute personne qui texte votre numéro est ajoutée ici.",
  fieldLastActivity: "Dernière activité",
  noTextingActivity: "Aucun échange de textos pour l'instant",
  loadMore: "Afficher plus",

  // ── La barre d'actions ──────────────────────────────────────────────────
  newContact: "Nouveau client",
  exporting: "Exportation…",
  exportAction: "Exporter",
  importContacts: "Importer des clients",
  importFromPhone: "Choisir sur ce téléphone",
  exportFailed: "L'exportation a échoué. Réessayez.",

  // ── Ajouter un client à la main ─────────────────────────────────────────
  optional: "Facultatif",
  adding: "Ajout…",
  addContact: "Ajouter le client",
  contactAdded: "Client ajouté",
  contactUpdated: "Fiche mise à jour : {name}",
  phoneInvalid: "Entrez un numéro à 10 chiffres des États-Unis ou du Canada.",
  addContactFailed: "Impossible d'ajouter ce client. Réessayez.",

  // ── Les doublons, et leur fusion ────────────────────────────────────────
  merge: "Fusionner",
  isHereTwice: "{name} est là deux fois",
  twoLookLikeOne: "Deux clients semblent être la même personne",
  twoNumbers: "{first} et {second}",
  showMorePairs: "Afficher {count} de plus",
  mergeKeepWhich: "Lequel voulez-vous garder ?",
  lastActiveWhen: "Dernière activité : {when}",
  mergeEverythingMoves:
    "Tout passe à celui que vous gardez. Les deux numéros continuent de fonctionner.",
  merging: "Fusion…",
  mergedOptedOut:
    "Fusionné. Ce client est désabonné : rien ne sera envoyé à l'un ou l'autre " +
    "numéro.",
  merged: "Fusionné.",
  mergeFailed: "Impossible de fusionner. Réessayez dans un moment.",

  // ── Annuler une fusion ──────────────────────────────────────────────────
  mergedFromLine: "Fusionné depuis {name} ({date})",
  unmergeAction: "Défusionner",
  unmergeTitle: "Défusionner {name} ?",
  unmergeBody:
    "{name} redevient un client distinct, avec son propre numéro. Ses " +
    "conversations restent sous cette fiche, car on ne peut pas savoir quel " +
    "fil venait de quelle fiche. Si l'un des numéros était désabonné, il le " +
    "reste.",
  unmergeConfirm: "Défusionner",
  unmerging: "Défusion…",
  unmerged: "Défusionné. {name} est de nouveau un client distinct.",
  unmergeFailed: "Impossible de défusionner. Réessayez dans un moment.",
  mergedUndone: "Fusion annulée.",

  // ── Étiquettes sur un client ────────────────────────────────────────────
  contactTagsCard: "Étiquettes",
  tagFilterLabel: "Filtrer par étiquette",
  tagFilteredEmptyTitle: "Aucun client n'a cette étiquette",

  // ── Agir sur plusieurs clients ──────────────────────────────────────────
  selectContact: "Sélectionner {name}",
  bulkTags: "Étiquettes",
  bulkNoTags:
    "Aucune étiquette pour l'instant. Ajoutez-en une depuis la fiche d'un client.",
  bulkExport: "Exporter",
  bulkMerge: "Fusionner",
  bulkDelete: "Supprimer",
  bulkTagged: "{count} client(s) étiqueté(s) {tag}.",
  bulkUntagged: "Étiquette {tag} retirée de {count} client(s).",
  bulkNothingChanged: "Rien à changer. Ils correspondent déjà.",
  bulkSomeMissing: "{count} introuvable(s), ignoré(s).",
  bulkFailed: "Impossible de mettre à jour ces clients. Réessayez.",
  bulkDeleteTitle: "Supprimer {count} clients ?",
  bulkDeleteBody:
    "Ils disparaissent de votre liste de clients. Les conversations et les " +
    "messages restent, et un client revient automatiquement s'il vous écrit " +
    "de nouveau.",
  bulkDeleteConfirm: "Supprimer {count}",
  bulkDeleted: "{count} clients mis à la corbeille",

  // ── L'historique de ce client, en document ──────────────────────────────
  exportHistoryAction: "Exporter les textos et les appels",
  exportHistoryNote:
    "Enregistre vos textos, photos et appels avec ce client sur une page à imprimer ou à envoyer.",
  exportHistoryNoteOwnerTold:
    "Enregistre vos textos, photos et appels avec ce client sur une page à imprimer ou à envoyer. " +
    "Le propriétaire en est avisé par courriel.",
  exportPeriod: "Quels textos et appels",
  exportAll: "Tous",
  exportDates: "Choisir les dates",
  exportFrom: "Du",
  exportTo: "Au",
  exportStart: "Exporter",

  // ── L'historique d'appels sur la fiche ──────────────────────────────────
  callHistory: "Historique d'appels",
  callHistoryLoading: "Chargement de l'historique d'appels",
  callsLoadFailed: "Impossible de charger ses appels.",
  callsLoadFailedDetail: "Vérifiez votre connexion et réessayez.",
  noCallsYet: "Aucun appel avec ce client pour l'instant.",
  noCallsYetDetail: "Les appels entre vous et ce client apparaîtront ici.",
  showMore: "Afficher plus",

  // ── Toute la relation, en un seul fil ───────────────────────────────────
  historyLoading: "Chargement de son historique",
  historyLoadFailed: "Impossible de charger son historique.",
  historyLoadFailedDetail: "Réessayez dans un moment.",
  historyEmpty: "Rien pour l'instant.",
  historyEmptyDetail:
    "Les textos, les appels et les tâches de ce client s'accumuleront ici.",
  jumpToDate: "Aller à une date de cet historique",
  showEarlier: "Afficher les plus anciens",
  timelineJob: "Tâche",
  timelineCallAnsweredBy: "Appel pris par {name}",
  timelineCallAnswered: "Appel pris",
  timelineVoicemail: "Message vocal",
  timelineMissedCall: "Appel manqué",
  timelineConversation: "Conversation",
  timelineDone: "Faite",
  timelineDue: "Échéance {date}",
  timelineOpen: "Ouverte",
  timelineTalkedFor: "Durée de l'appel : {duration}",
  timelineNoAnswer: "Sans réponse",
  timelineClosed: "Fermée",

  // ── La question que chaque porte d'importation doit poser ───────────────
  consentLabelFile:
    "Toutes les personnes de ce fichier ont accepté de recevoir des textos de " +
    "cette entreprise.",
  consentLabelPicked:
    "Toutes les personnes que je choisis ont accepté de recevoir des textos de " +
    "cette entreprise.",
  consentFactNoTexts: "L'importation n'envoie aucun texto.",
  consentFactStop: "Toute personne ayant répondu STOP reste bloquée.",
  consentFactExisting:
    "Les clients qui ont déjà un consentement au dossier conservent celui-ci.",

  // ── Les lignes importées sans consentement enregistré ───────────────────
  staysOptedOutOne: "1 reste désabonné",
  staysOptedOutMany: "{count} restent désabonnés",
  askedToStop: "Ces personnes vous ont demandé de ne plus leur écrire.",
  andMore: "…et {count} de plus.",
  importAddedOne: "1 ajouté",
  importAddedMany: "{count} ajoutés",
  importUpdated: "{count} mis à jour",
  importNobody: "Personne n'a été ajouté",
  importLeftOut: "Non importés",
  importLeftOutOne: "Non importé",
  importRow: "Ligne {row}",
  importCard: "Fiche {row}",
  reasonNoNumber: "Aucun numéro de téléphone",
  reasonBadNumber: "{number} n'est pas un numéro des États-Unis ou du Canada",
  reasonRepeated: "Même numéro qu'un autre dans le fichier",
  importLimit: "Un fichier CSV ou vCard, jusqu'à {count} personnes.",
  importChooseFile: "Choisir un fichier",
  importTooBig: "Ce fichier dépasse {size} Mo. Divisez-le et importez-le en parties.",
  importTooMany: "Cela dépasse {count} personnes. Divisez le fichier et importez-le en parties.",
  importUnreadable: "Impossible de lire ce fichier. Choisissez un CSV ou une vCard (.vcf).",
  notRecognised: "Non reconnue",

  // ── Le sommaire d'importation partagé ───────────────────────────────────
  replaceExistingDetails: "Remplacer les renseignements existants",
  vcardImportDetail: "Importer ce renseignement",
  importDetailWarnings: "Renseignements qui n’ont pas pu être importés",
  importFailed: "L'importation a échoué. Réessayez.",

  // ── Importer depuis le carnet d'adresses du téléphone ───────────────────
  pickerUnavailable:
    "La sélection depuis votre téléphone n'est pas offerte sur cet appareil.",
  pickerNoNumbers: "Aucune des personnes choisies n'a de numéro de téléphone.",
  importing: "Importation…",

  // ── Importer une vCard ──────────────────────────────────────────────────
  vcardCardsTitle: "Qu'y a-t-il sur ces fiches ?",
  vcardPropertyQuestion: "Qu'est-ce que {property} ?",
  vcardSkipIt: "Ignorer",
  vcardTypeOf: "Type ({name})",
  vcardPartOf: "{name} ({part})",
  vcardNote: "Note",
  vcardCategory: "Catégorie",
  vcardBirthday: "Anniversaire",
  vcardAnniversary: "Anniversaire de mariage",
  vcardWebsite: "Site Web",
  vcardPhoto: "Photo",
  vcardLogo: "Logo",
  vcardNickname: "Surnom",
  vcardPosition: "Poste",
  vcardRole: "Rôle",
  vcardGender: "Genre",
  vcardLanguage: "Langue",
  vcardTimeZone: "Fuseau horaire",
  vcardLocation: "Emplacement",
  vcardHeading: "Intitulé",
  vcardRelated: "Personne liée",
  vcardSocial: "Profil social",
  vcardChat: "Compte de clavardage",
  vcardMadeBy: "Créée par",
  vcardLastChanged: "Dernière modification",
  vcardCardId: "Identifiant de la fiche",

  // ── Importer un CSV ─────────────────────────────────────────────────────
  answerPhone: "Numéro de téléphone",
  answerName: "Nom complet",
  answerFirstName: "Prénom",
  answerLastName: "Nom de famille",
  answerAddress: "Adresse",
  answerNotes: "Notes",
  answerOtherPhone: "Autres numéros de téléphone",
  answerEmail: "Courriel",
  answerBusinessName: "Nom de l'entreprise",
  answerTags: "Étiquettes",
  answerCustomFields: "Champs personnalisés",
  answerOptedOut: "Ne pas texter",
  chooseWhatThisIs: "Choisir",
  columnNoHeader: "Colonne {number} (sans en-tête)",
  columnQuoted: "« {header} »",
  columnAllBlank: "Vide sur chaque ligne",
  columnQuestion: "Qu'est-ce que {column} ?",
  csvNeedsHeader: "Ce fichier a besoin d'une ligne d'en-tête et d'au moins un client.",
  csvColumnsTitle: "Qu'y a-t-il dans vos colonnes ?",
  columnsConflict: "{columns} sont toutes deux réglées sur {answer}. Changez-en une.",
  columnUnreadable:
    "{column} contient {values}. Écrivez {trueValues} pour les personnes à bloquer et {falseValues} ou rien pour les autres, ou faites un autre choix.",
  skipTheRest: "Ignorer le reste",
  joinAnd: " et ",
  doNotTextNote:
    "Les lignes marquées « yes » ou « x » ne reçoivent jamais de texto. « no » ou une case vide ne change rien.",
  doNotTextCards:
    "Toute personne dont la fiche contient ceci ne reçoit jamais de texto, quelle que soit la valeur.",
  previewAction: "Aperçu de l'importation",
  gateAnswerEvery: "Faites un choix à chaque ligne pour continuer.",
  gatePhone: "Réglez une colonne sur Numéro de téléphone pour continuer.",
  previewTitle: "Vérifiez avant d'importer",
  previewCounts: "{count} à importer",
  previewCountsSkippedOne: "{count} à importer, 1 non importé",
  previewCountsSkipped: "{count} à importer, {skipped} non importés",
  importCount: "Importer {count} clients",
  importCountOne: "Importer 1 client",
  downloadLeftOut: "Télécharger les non importés",
};
