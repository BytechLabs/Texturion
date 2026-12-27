import type { Translated } from "../translated";

/**
 * #245 — the words the schedule-feed card says, in both languages.
 *
 * ## Register
 *
 * Written for the crew member, not for whoever will implement the sync later.
 * So: "your calendar", "your scheduled work" — never "ICS", "iCalendar",
 * "endpoint" or "subscription URL" in the body copy. The one place the format
 * is named at all is where somebody has to recognise it in their calendar app's
 * own dialog, and even there it is described rather than abbreviated.
 *
 * ## What the copy has to carry that the UI cannot
 *
 * Two facts, both of which cost somebody an afternoon if they are missing:
 *
 * 1. The URL is shown ONCE. The server keeps a hash, so there is no screen
 *    anywhere that can show it again — losing it means rotating, and rotating
 *    breaks the calendar they already set up. Said before they generate it, not
 *    after.
 * 2. Anyone holding the URL can read that schedule. It is a password in the
 *    shape of a link, and it will be pasted into a third-party app, so the
 *    warning has to be in the words rather than implied by the amber border.
 */
export const calendarFeedEn = {
  sectionTitle: "Calendar",
  sectionDescription: "See your tasks in the calendar you already use.",
  linkBroken: "This link did not work (error {status}). Get a new link and try again.",
  linkUnreachable:
    "Could not reach this link to check it. Check your connection, then try again.",
  linkCheckAgain: "Check again",

  create: "Set up my calendar",
  rotate: "Get a new link",
  revoke: "Turn it off",
  /** The second press. Says what breaks, rather than asking "are you sure". */

  copy: "Copy link",
  copied: "Copied",

  /** The fact that answers "did I finish setting this up?". */
  lastRead: "Your calendar last checked {when}",
  neverRead: "Your calendar hasn't picked it up yet. That can take a few minutes.",

  linkTitle: "Calendar link",
  addToGoogle: "Add to Google Calendar",
  addToApple: "Add to Apple Calendar",
  linkLabel: "Link for other calendar apps",
  linkPrivate: "Anyone with this link can see your tasks. We can't show it again later.",
  rotateTitle: "Get a new link?",
  rotateBody:
    "The calendar you added with the old link stops updating. Add the new link the same way.",
  revokeTitle: "Turn off your calendar link?",
  revokeBody: "Your calendar stops getting your tasks. You can set it up again at any time.",
  failed: "That didn't go through. Try again.",

  twoWayDisclosure:
    "Change a task's due date in either place, and move booked visits in Planner. Loonext never imports other events or invites customers. Connecting turns off your calendar link, so nothing shows twice.",

  googleProvider: "Google Calendar",
  microsoftProvider: "Microsoft 365",
  connectGoogle: "Connect Google Calendar",
  connectMicrosoft: "Connect Microsoft 365",
  connecting: "Opening calendar sign-in…",
  finishing: "Connecting your calendar…",

  disconnected: "Disconnected",
  connectionError:
    "Loonext could not verify this calendar. Reconnect it to resume syncing.",
  connectionRetrying:
    "A calendar update failed. Loonext will retry automatically.",
  connectionStale:
    "Calendar sync has not been verified recently. Reminders stay paused until verification succeeds.",
  connectionCleanupFailed:
    "Loonext disconnected this calendar but could not confirm removal of old Loonext data at the provider. Review that calendar and its access.",
  connectionDisconnecting: "Disconnecting. You can connect again once this is done.",

  attentionTitle: "Changed in your calendar",
  remindersWait: "No reminders go out for these until they're settled.",
  remindersStopped: "Reminders stopped",
  attentionLoadFailed: "We couldn't load what changed in your calendar.",
  conflictAsk: "Different in {provider}. Which one is right?",
  conflictNotes: "The notes differ too. Only the ones with the time you pick are kept.",
  conflictGone: "Changed in Loonext, but removed from {provider}.",
  conflictUnusable: "Changed in Loonext, and in {provider} in a way we can't follow.",
  putBack: "Put it back in {provider}",
  timeRange: "{start} to {end}",
  inLoonext: "In Loonext",
  inProvider: "In {provider}",
  removed: "Removed from {provider}.",
  removedFrom: "Removed from {provider}. It was {time}.",
  refusedAllDay: "It's an all-day event in {provider} now. Give it a start time there.",
  refusedTime: "Its times in {provider} don't work. Check the start and end there.",
  refusedZone: "We don't know its time zone in {provider}. Pick another one there.",
  refusedTitle: "Its title in {provider} is empty or over 500 characters. Fix it there.",
  refusedNotes: "Its notes in {provider} are over 5,000 characters. Shorten them there.",
  refusedDate: "Its date in {provider} is too far off. Pick one within a year there.",
  refusedMeeting: "It has guests or an online meeting in {provider} now, so we leave it alone. Take those off to link it again.",
  refusedRepeats: "It repeats in {provider} now. Make it a single event there.",
  refusedUnknown: "It changed in {provider} in a way we can't follow. Check it there.",
  cancelJob: "It's cancelled",
  jobCancelled: "Cancelled, and marked done.",
  movedJob: "It moved",
  newDateLabel: "New date and time",
  newDateTimeZone: "This time is in {zone}.",
  saveMovedDate: "Save new time",
  resolutionFailed: "That didn't save. Try again.",
  movedDateRequired: "Choose the new date and time first.",
  movedDateAmbiguous:
    "That clock time happens twice because daylight saving time ends. Choose a different time.",
  movedDateNonexistent:
    "That clock time does not exist because daylight saving time starts. Choose a different time.",

  reauthorize: "Reconnect",
  disconnect: "Disconnect",
  disconnectTitle: "Disconnect this calendar?",
  connectedToast: "Calendar connected.",
  replacementRequiresDisconnect:
    "A different calendar is already connected. Disconnect it before connecting this one.",
  disconnectInProgress:
    "Calendar cleanup is still in progress. Wait for it to finish before reconnecting.",
  disconnectedToast: "Calendar disconnected.",
  authorizationFailed: "Calendar sign-in could not be completed. Try again.",
  disconnectFailed: "That calendar could not be disconnected. Try again.",
  connectionsLoading: "Loading calendar connections…",
  connectionsLoadFailed: "Your calendar connections could not be loaded.",
} as const;

export const calendarFeedFr: Translated<typeof calendarFeedEn> = {
  sectionTitle: "Calendrier",
  sectionDescription: "Voyez vos tâches dans le calendrier que vous utilisez déjà.",
  linkBroken: "Ce lien ne fonctionne pas (erreur {status}). Obtenez un nouveau lien et réessayez.",
  linkUnreachable:
    "Impossible de joindre ce lien pour le vérifier. Vérifiez votre connexion, puis réessayez.",
  linkCheckAgain: "Vérifier à nouveau",

  create: "Configurer mon calendrier",
  rotate: "Obtenir un nouveau lien",
  revoke: "Désactiver",
  // The same "say what breaks" rule as the English, kept short enough to fit a
  // button: the consequence, not a confirmation question.

  copy: "Copier le lien",
  copied: "Copié",

  lastRead: "Votre calendrier a vérifié pour la dernière fois {when}",
  neverRead: "Votre calendrier ne l'a pas encore lu. Cela peut prendre quelques minutes.",

  linkTitle: "Lien de calendrier",
  addToGoogle: "Ajouter à Google Agenda",
  addToApple: "Ajouter au calendrier Apple",
  linkLabel: "Lien pour les autres applications de calendrier",
  linkPrivate:
    "Toute personne qui a ce lien peut voir vos tâches. Nous ne pourrons plus l'afficher plus tard.",
  rotateTitle: "Obtenir un nouveau lien ?",
  rotateBody:
    "Le calendrier ajouté avec l'ancien lien cesse de se mettre à jour. Ajoutez le nouveau lien de la même façon.",
  revokeTitle: "Désactiver votre lien de calendrier ?",
  revokeBody:
    "Votre calendrier ne reçoit plus vos tâches. Vous pouvez le configurer de nouveau à tout moment.",
  failed: "Ça n'a pas fonctionné. Réessayez.",

  twoWayDisclosure:
    "Changez l'échéance d'une tâche d'un côté ou de l'autre, et déplacez les visites réservées dans le Planificateur. Loonext n'importe jamais d'autres événements et n'invite jamais de clients. La connexion désactive votre lien de calendrier, pour que rien n'apparaisse deux fois.",

  googleProvider: "Google Agenda",
  microsoftProvider: "Microsoft 365",
  connectGoogle: "Connecter Google Agenda",
  connectMicrosoft: "Connecter Microsoft 365",
  connecting: "Ouverture de la connexion au calendrier…",
  finishing: "Connexion de votre calendrier…",

  disconnected: "Déconnecté",
  connectionError:
    "Loonext n'a pas pu vérifier ce calendrier. Reconnectez-le pour reprendre la synchronisation.",
  connectionRetrying:
    "Une mise à jour du calendrier a échoué. Loonext réessaiera automatiquement.",
  connectionStale:
    "La synchronisation du calendrier n'a pas été vérifiée récemment. Les rappels restent en pause jusqu'à une vérification réussie.",
  connectionCleanupFailed:
    "Loonext a déconnecté ce calendrier, mais n'a pas pu confirmer la suppression des anciennes données Loonext chez le fournisseur. Vérifiez ce calendrier et ses accès.",
  connectionDisconnecting:
    "Déconnexion en cours. Vous pourrez connecter un calendrier de nouveau ensuite.",

  attentionTitle: "Modifié dans votre calendrier",
  remindersWait: "Aucun rappel ne part pour ces tâches tant que ce n'est pas réglé.",
  remindersStopped: "Rappels arrêtés",
  attentionLoadFailed: "Impossible de charger ce qui a changé dans votre calendrier.",
  conflictAsk: "Différente dans {provider}. Laquelle est la bonne ?",
  conflictNotes: "Les notes diffèrent aussi. Seules celles de l'heure choisie sont gardées.",
  conflictGone: "Modifiée dans Loonext, mais retirée de {provider}.",
  conflictUnusable: "Modifiée dans Loonext, et dans {provider} d'une façon que nous ne pouvons pas suivre.",
  putBack: "Le remettre dans {provider}",
  timeRange: "{start} à {end}",
  inLoonext: "Dans Loonext",
  inProvider: "Dans {provider}",
  removed: "Retirée de {provider}.",
  removedFrom: "Retirée de {provider}. Elle était prévue {time}.",
  refusedAllDay: "C'est maintenant un événement d'une journée entière dans {provider}. Donnez-lui une heure de début là-bas.",
  refusedTime: "Ses heures dans {provider} ne fonctionnent pas. Vérifiez le début et la fin là-bas.",
  refusedZone: "Nous ne connaissons pas son fuseau horaire dans {provider}. Choisissez-en un autre là-bas.",
  refusedTitle: "Son titre dans {provider} est vide ou dépasse 500 caractères. Corrigez-le là-bas.",
  refusedNotes: "Ses notes dans {provider} dépassent 5 000 caractères. Raccourcissez-les là-bas.",
  refusedDate: "Sa date dans {provider} est trop loin. Choisissez-en une à moins d'un an là-bas.",
  refusedMeeting: "Il a maintenant des invités ou une réunion en ligne dans {provider}, alors nous n'y touchons pas. Retirez-les pour le relier de nouveau.",
  refusedRepeats: "Il se répète maintenant dans {provider}. Faites-en un seul événement là-bas.",
  refusedUnknown: "Il a changé dans {provider} d'une façon que nous ne pouvons pas suivre. Vérifiez-le là-bas.",
  cancelJob: "Elle est annulée",
  jobCancelled: "Annulée, et marquée comme terminée.",
  movedJob: "Elle est déplacée",
  newDateLabel: "Nouvelle date et heure",
  newDateTimeZone: "Cette heure est dans le fuseau {zone}.",
  saveMovedDate: "Enregistrer la nouvelle heure",
  resolutionFailed: "Ça n'a pas été enregistré. Réessayez.",
  movedDateRequired: "Choisissez d'abord la nouvelle date et l'heure.",
  movedDateAmbiguous:
    "Cette heure se produit deux fois à la fin de l'heure avancée. Choisissez une autre heure.",
  movedDateNonexistent:
    "Cette heure n'existe pas au début de l'heure avancée. Choisissez une autre heure.",

  reauthorize: "Reconnecter",
  disconnect: "Déconnecter",
  disconnectTitle: "Déconnecter ce calendrier ?",
  connectedToast: "Calendrier connecté.",
  replacementRequiresDisconnect:
    "Un autre calendrier est déjà connecté. Déconnectez-le avant de connecter celui-ci.",
  disconnectInProgress:
    "Le nettoyage du calendrier est toujours en cours. Attendez qu’il soit terminé avant de vous reconnecter.",
  disconnectedToast: "Calendrier déconnecté.",
  authorizationFailed:
    "La connexion au calendrier n'a pas pu être terminée. Réessayez.",
  disconnectFailed: "Ce calendrier n'a pas pu être déconnecté. Réessayez.",
  connectionsLoading: "Chargement des connexions de calendrier…",
  connectionsLoadFailed:
    "Vos connexions de calendrier n'ont pas pu être chargées.",
};
