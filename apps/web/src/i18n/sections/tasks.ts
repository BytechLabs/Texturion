/**
 * #228 — the words jobs and scheduled sends says, in both languages.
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
 * Grouped by the screen a translator would be looking at, not alphabetically:
 * the shared task vocabulary first (it is the reason "Done" is one word here
 * and three keys: a status, a button that marks one done and a heading over
 * finished ones are three different French words), then each surface.
 */
import type { Translated } from "../translated";

export const tasksEn = {
  planner: "Planner",
  planWaitingOne: "1 task to book",
  planWaitingMany: "{count} tasks to book",
  planMoreTasks: "Showing the tasks due first.",
  planDue: "Due {day}",
  planBook: "Book",
  planBookTask: "Book a task",
  planBookAll: "Book all",
  planBookAllTitle: "Book all tasks",
  planBookAllPeople: "Share the tasks nobody is on between",
  planBookAllOne: "Book 1 visit",
  planBookAllMany: "Book {count} visits",
  planBookedAllOne: "1 visit booked.",
  planBookedAllMany: "{count} visits booked.",
  planNoRoom: "No room in these two weeks",
  planSameAgain: "{days}, same as the week before",
  planWeekAfter: "{days}, the week after",
  planBookedLaterOne: "1 visit booked for the week after.",
  planBookedLaterMany: "{count} visits booked for the week after.",
  planBookedSomeLater: "{count} visits booked, {later} of them the week after.",
  planLastVisit: "Last visit {day}",
  planBookedUntil: "Booked until {day}",
  planTextBooked: "Text the customers about their visit",
  planBookAllAria: "Check the days, times and people, then book them all.",
  planBookOn: "Book {name} on {day}",
  planFormAria: "Choose who, which days and what time.",
  planTaskPlaceholder: "Choose or add a task",
  planTaskSearch: "Search or type a new task",
  planWho: "Who",
  planDays: "Days",
  planEarlier: "Earlier days",
  planLater: "Later days",
  planAddDay: "Add a day",
  planAddDayOrPerson: "Add a day or person",
  planAddPerson: "Add a person",
  planMove: "Move",
  planMoveDay: "Move day",
  planMoveFrom: "Day to move",
  planDayBooked: "{day}, already booked",
  planMoveVisits: "Move visits",
  planMoveDayTitle: "Move {day}",
  planMoveVisitsTitle: "Move {name}'s visits",
  planMoveAria: "Choose whose visits move, who goes and the new day.",
  planWhose: "Whose visits",
  planEverybody: "Everybody",
  planWhoGoes: "Who goes",
  planGiveTo: "Give to {name}",
  planNewTimes: "New times",
  planWas: "Was {time}",
  planMoveNone: "Nothing left to move on this day.",
  planTextCustomers: "Text the customers about the change",
  planMoved: "Moved to {when}.",
  planGiven: "{name} has these visits now.",
  planFrom: "From",
  planTo: "To",
  planOpenTask: "Open task",
  planRemove: "Remove this visit",
  planRemoveLater: "Remove this and later visits",
  planRemoveAll: "Remove all {count} visits",
  planBooked: "Booked {who} for {when}.",
  planBookedNobody: "Booked for {when}. Nobody is going yet.",
  planNobody: "Nobody yet",
  planBookNobodyOn: "Book a task on {day}, with nobody going yet",
  planText: "Text {name} about this visit",
  planTextCustomer: "Text the customer about this visit",
  planTheCustomer: "The customer",
  planTextToday: "{name} gets a text at {time}.",
  planTextTomorrow: "{name} gets a text tomorrow at {time}.",
  planLaterToo: "Change the later visits too",
  planEveryTime: "Same every time it repeats.",
  planDayCount: "{count} days",
  planRemoved: "Booking removed.",
  planOff: "Day off",
  planOffDays: "Off {days}",
  planNotWorking: "Not working: {names}",
  planNeverWorks: "Not working",
  planNeedsLook: "Needs a look",
  planNothing: "Nothing booked",
  planTimeOff: "Time off",
  planTimeOffTitle: "Time off for {name}",
  planTimeOffHint: "Pick a day, or the first and last day.",
  planTimeOffSave: "Take {days} off",
  planTimeOffSaved: "Time off saved.",
  planTimeOffRemoved: "Time off removed.",
  planTimeOffRemove: "Remove {days}",
  planStillBookedOne: "1 visit is still booked.",
  planStillBookedMany: "{count} visits are still booked.",
  planWeeklyHours: "Weekly hours",
  planHoursTitle: "Hours for {name}",
  planHoursAria: "Choose the days and times this person works.",
  planCompanyHours: "Use company hours",
  planPrevWeek: "Previous week",
  planNextWeek: "Next week",
  planLoadFailed: "Planner couldn't load.",
  planWarnOverlap: "Overlaps {title}",
  planWarnOff: "Not working that day",
  planWarnHours: "Outside working hours",
  planWarnTravel: "Needs {minutes} more min to drive there",
  planWarnWindow: "Outside the customer's hours",
  // -------------------------------------------------------------------------
  // Shared task vocabulary.
  // -------------------------------------------------------------------------
  unassigned: "Unassigned",
  teammate: "Teammate",
  aTeammate: "A teammate",
  assignee: "Assignee",
  statusOpen: "Open",
  statusDone: "Done",
  overdue: "Overdue",
  calendarHold: "Calendar needs a decision",
  today: "Today",
  tomorrow: "Tomorrow",
  /** The same days inside a sentence, as in "Due tomorrow". */
  onToday: "today",
  onTomorrow: "tomorrow",
  thisWeek: "This week",
  nextWeek: "Next week",
  later: "Later",
  noDate: "No date",
  dueWhen: "Due {when}",
  assign: "Assign",
  markDone: "Mark done",
  markNotDone: "Mark not done",
  /** Appended to the signed-in member's own name in a picker. */
  youSuffix: " (you)",
  tasksLoadFailed:
    "We couldn't load your tasks. Check your connection and try again.",

  // -------------------------------------------------------------------------
  // The calm empty state.
  // -------------------------------------------------------------------------
  emptyFiltered: "No tasks match.",
  emptyTitle: "No open tasks.",
  emptyBody:
    "Add one with New task, or turn a customer's text into one from its ⋯ menu.",

  // -------------------------------------------------------------------------
  // New task (#689): a task with no text or call behind it.
  // -------------------------------------------------------------------------
  newTask: "New task",
  newTaskTitleLabel: "What needs doing?",
  newTaskTitlePlaceholder: "Fix Maria's sink tomorrow 9am",
  newTaskInThisConversation: "Linked to this conversation",
  newTaskCreate: "Create task",
  newTaskCreating: "Creating…",
  alreadyMade: "Already made from this:",
  alreadyATask: "This is already a task.",
  newTaskCreated: "Task created.",
  newTaskFailed: "Couldn't create the task. Try again.",
  newTaskTitleRequired: "Give the task a title.",
  linkedConversation: "Open the conversation",

  pageTitle: "Tasks",

  // -------------------------------------------------------------------------
  // The search and filters above the list.
  // -------------------------------------------------------------------------
  searchPlaceholder: "Search tasks",
  clearSearch: "Clear search",
  filter: "Filter",
  everyone: "Everyone",
  justMe: "Just me",
  clearFilters: "Clear filters",
  showAll: "Show all tasks",

  // -------------------------------------------------------------------------
  // The selection bar over the list (#478).
  // -------------------------------------------------------------------------
  selectTasks: "Select tasks",
  bulkMarkDone: "Mark done",
  selectAll: "Select all {count}",
  bulkMarkedDoneOne: "Marked {count} task done",
  bulkMarkedDoneMany: "Marked {count} tasks done",
  bulkMarkedNotDoneOne: "Marked {count} task not done",
  bulkMarkedNotDoneMany: "Marked {count} tasks not done",
  bulkAssignedOne: "Assigned {count} task",
  bulkAssignedMany: "Assigned {count} tasks",
  bulkPrioritySetOne: "Set the priority of {count} task",
  bulkPrioritySetMany: "Set the priority of {count} tasks",
  bulkLabelAddedOne: "Tagged {count} task",
  bulkLabelAddedMany: "Tagged {count} tasks",
  bulkLabelRemovedOne: "Removed the tag from {count} task",
  bulkLabelRemovedMany: "Removed the tag from {count} tasks",
  bulkDeletedOne: "Deleted {count} task",
  bulkDeletedMany: "Deleted {count} tasks",
  bulkFailed: "That didn't go through. Nothing was changed.",

  // -------------------------------------------------------------------------
  // The list.
  // -------------------------------------------------------------------------
  columnTask: "Task",
  selectRowAria: "Select {title}",
  loadingMore: "Loading…",
  loadMore: "Load more",
  showMore: "Show {count} more",
  showDone: "Show done",
  hideDone: "Hide done",
  nothingDone: "Nothing is done yet.",
  markedDone: "Marked done.",
  directions: "Directions",
  directionsFirst: "Directions to the first {count}",

  // -------------------------------------------------------------------------
  // The moves in a task's menu.
  // -------------------------------------------------------------------------

  confirmed: "Confirmed",
  addCustomer: "Add a customer",
  searchCustomers: "Search customers",
  noCustomerFound: "No customer found.",
  removeCustomer: "Remove customer",
  customerRemoved: "Customer removed",
  dueDate: "Due date",
  addDueDate: "Add a due date",
  dueTime: "Time",
  dueDone: "Done",
  removeDate: "Remove date",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  addAddress: "Add an address",
  details: "Details",
  addDetails: "Add details",
  checklist: "Checklist",
  checklistAdd: "Add an item",
  checklistProgress: "{done} of {total} done",
  checklistRemove: "Remove {item}",
  checklistRemoved: "Item removed",
  assignSomeone: "Assign someone",
  label: "Tag",
  bookedWhen: "Booked {when}",
  bookAgain: "Book again",
  bookTime: "Book a time",
  /** Opens the details a task doesn't have yet. */
  addMore: "More",
  linkTask: "Link to another task",
  customerConfirmed: "Customer confirmed",
  tellMeOfChanges: "Notify me of changes",
  following: "Following",
  repeatTextCustomer: "Text {name} before each visit",
  repeatTextEveryVisit: "Text the customer before each visit",
  correctionQueued: "{name} will be told about the schedule change.",
  correctionQueuedAnonymous: "The customer will be told about the schedule change.",
  correctionEdit: "Edit text",
  correctionCancel: "Don't send",

  // -------------------------------------------------------------------------
  // The task detail panel — the drawer and the /tasks/[id] route.
  // -------------------------------------------------------------------------
  detailNotFound: "This task doesn't exist or was removed.",
  detailLoadFailed: "We couldn't load this task.",
  titleAria: "Task title",
  actionsAria: "Task actions",
  /** The menu item that marks the task done, as a verb. */
  markDoneAction: "Done",
  followedToast: "You'll hear when this task changes.",
  unfollowedToast: "You won't get updates on this task.",
  followFailed: "Couldn't change that. Try again.",
  deleteTask: "Delete task",
  doneNeedsAccessTitle:
    "Marking this done needs access to the conversation it came from",
  noAccessNotice:
    "Its messages and notes are hidden because you don't have access to its number.",
  sourceMessageAria: "Source message",
  /** Stands in for the body of a source message that was only a picture. */
  sourcePhotoOnly: "A photo",
  /** #718: names where a task came from; shown only when there is a source. */
  linkFromText: "From a text from {name}",
  linkFromTextUnnamed: "From a text",
  linkFromCall: "From a call with {name}",
  linkNote: "Mentioned in a note",
  /** The source section of a task that was promoted from a call (D64). */
  sourceCallAria: "Source call",
  /** Talk time of the call the task came from, e.g. "Talked for 3 min". */
  callTalkTime: "Talked for {duration}",
  remindCustomer: "Remind this customer",
  remindersNoneQueued: "No reminders are scheduled.",
  remindersQueued: "Next reminder sends {when}.",
  remindersSent: "A reminder was sent.",
  remindersHeld: "A reminder is on hold.",
  attachments: "Photos and files",
  addedPhoto: "Added a photo",
  addedPhotos: "Added {count} photos",
  addedFile: "Added a file",
  addedFiles: "Added {count} files",
  activity: "Activity",
  deleteConfirmTitle: "Delete this task?",
  deleteConfirmBody:
    "This task has {summary}. Deleting it removes the task and its activity " +
    "for everyone. This can't be undone.",
  attachFilesAria: "Attach files to this note",
  notePlaceholder: "Add a note",
  notePost: "Post",
  noteFileFailed:
    "Your note is posted, but a file didn't upload. Send it again.",
  noteFilesFailed:
    "Your note is posted, but {count} files didn't upload. Send them again.",
  address: "Address",
  addrFromMessage: "From the message",
  addrFromContact: "From the contact",
  addrFromAreaCode: "Inferred from area code",
  renameFailed: "Couldn't rename this task.",
  descriptionSaveFailed: "Couldn't save the description.",
  reassignFailed: "Couldn't reassign this task.",
  assigneesAria: "Assigned to {names}",
  assigneeMoreChip: "+{count}",
  assigneesNameAndMore: "{name} and {count} more",
  assigneesMax: "A task can have up to {max} people.",
  bulkAssignApply: "Add to tasks",
  bulkAssignHint: "People you pick are added to every selected task. Nobody is taken off.",
  dueChangeFailed: "Couldn't change the due date.",
  deleted: "Task deleted.",
  deleteFailed: "Couldn't delete this task.",
  updateFailed: "Couldn't update this task.",
  addressSaveFailed: "Couldn't save the address.",
  notePostFailed: "Couldn't post your note.",

  // -------------------------------------------------------------------------
  // The drawer shell and the standalone /tasks/[id] frame.
  // -------------------------------------------------------------------------
  drawerTitle: "Task details",
  drawerDescription: "Edit the task, review its activity, and add a note.",
  backToTasks: "Back to tasks",

  // -------------------------------------------------------------------------
  // The inline row quick-edits.
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Sharing a job's photos with the customer (#294).
  // -------------------------------------------------------------------------
  sendPhotosTo: "Text the photos to {name}",
  sendPhotosToCustomer: "Text the photos to the customer",
  photosSending: "Sending…",
  photosSent: "Photos sent.",
  photosSendFailed: "Couldn't send the photos. Try again.",
  photosLabelFailed: "Couldn't save that. Try again.",
  shareLinkFailed: "Couldn't make that link. Try again.",
  shareLinkCopied: "Link copied.",
  shareLinkSelectToCopy: "Select the link and copy it.",
  shareLinkOff: "The photo link no longer opens.",
  shareLinkOffFailed: "Couldn't turn that link off. Try again.",
  photosTextedTo: "Texted to {name}",
  photosTexted: "Texted to the customer",
  photosNotDelivered: "The photos weren't delivered.",
  shareCopy: "Copy link",
  shareTurnOff: "Stop sharing",
  shareMoreAria: "More ways to share",

  // -------------------------------------------------------------------------
  // Taking the work away as a file (#304).
  // -------------------------------------------------------------------------
  exportList: "Export this list",
  exportListNote:
    "Downloads a spreadsheet of the tasks in this list, with the filters you have set.",
  exportDownloadFailed: "The export could not be downloaded. Try again.",

  // -------------------------------------------------------------------------
  // What the write paths say when they roll back.
  // -------------------------------------------------------------------------
  doneNeedsAccessToast:
    "Marking this done needs access to the conversation it came from.",
  moveFailed: "Couldn't move that task. Try again.",
  rescheduleFailed: "Couldn't reschedule that task. Try again.",
  remindersOffToast:
    "Reminders off for this task. Anything queued has been cancelled.",
  remindersOnToast: "Reminders back on for this task.",
  remindersChangeFailed: "Couldn't change that. Try again.",

  // -------------------------------------------------------------------------
  // What a task carries, named in the delete confirmation (#89).
  // -------------------------------------------------------------------------
  deleteSummaryANote: "a note",
  deleteSummaryNotes: "{count} notes",
  deleteSummaryAFile: "a file",
  deleteSummaryFiles: "{count} files",
  deleteSummaryAnd: "{first} and {second}",

  // -------------------------------------------------------------------------
  // The task_* activity sentences (shared with the thread's system lines).
  // -------------------------------------------------------------------------
  eventCreated: "{by} turned this into a task",
  eventUnassigned: "{by} unassigned this task",
  eventAssigned: "{by} assigned this to {name}",
  eventReassigned: "{by} reassigned this task",
  eventDueCleared: "{by} cleared the due date",
  eventDueSet: "{by} set the due date to {due}",
  eventDeleted: "{by} removed this task",
  eventAttachmentAdded: "{by} attached a file",
  eventAttachmentRemoved: "{by} removed a file",

  // -------------------------------------------------------------------------
  // A task's own history and comments (#689).
  // -------------------------------------------------------------------------
  commentAria: "Comment on this task",
  commentEdited: "edited",
  commentEdit: "Edit",
  commentDelete: "Delete",
  commentSave: "Save",
  commentActionsAria: "Change this note",
  commentSaveFailed: "Couldn't save your change.",
  commentDeleteFailed: "Couldn't delete the comment.",

  // -------------------------------------------------------------------------
  // /scheduled — everything the workspace has queued (#233).
  // -------------------------------------------------------------------------
  scheduledTitle: "Scheduled",
  scheduledOneWaiting: "1 text waiting",
  scheduledManyWaiting: "{count} texts waiting",
  scheduledLoadFailed: "Couldn't load what's scheduled.",
  scheduledEmptyHint: "Anything you schedule shows up here.",
  scheduledNeedsYou: "Needs you",
  scheduledGoingOut: "Going out",
  scheduledWaiting: "Waiting",
  // #693 priority, labels and repeating tasks.
  priority: "Priority",
  priorityUrgent: "Urgent",
  priorityHigh: "High",
  priorityNormal: "Normal",
  priorityLow: "Low",
  priorityNone: "None",
  labels: "Tags",
  addLabel: "Add tag",
  addOrCreateLabel: "Add or create a tag",
  createLabelNamed: "Create “{name}”",
  labelMore: "+{count}",
  labelRemoveAria: "Remove tag {name}",
  labelAddFailed: "Couldn't add that tag. Try again.",
  labelRemoveFailed: "Couldn't remove that tag. Try again.",
  bulkSetPriority: "Set priority",
  repeat: "Repeat",
  repeats: "Repeats",
  repeatDays: "Days",
  repeatAfterDone: "Repeats {count} {unit} after it's done",
  repeatApply: "Apply",
  repeatEnded: "Repeat ended",
  repeatEnds: "Ends",
  repeatEndsAfter: "After a number of times",
  repeatEndsNever: "Never",
  repeatEndsOn: "On a date",
  repeatEvery1: "Repeats every {unit}",
  repeatEveryN: "Repeats every {count} {unit}",
  repeatEveryLabel: "Every",
  repeatEveryMin: "Every must be at least 1.",
  repeatKindAfterDone: "After it's done",
  repeatKindSchedule: "On a schedule",
  repeatMonthDay: "Repeats on day {date} of every month",
  repeatMonthDayEvery: "Repeats on day {date} every {count} months",
  repeatNeedsEndDate: "Pick an end date.",
  repeatNoYearly: "After it's done can't repeat yearly.",
  repeatNthMonthly: "Repeats on the {nth} {day} of every month",
  repeatNthMonthlyEvery: "Repeats on the {nth} {day} every {count} months",
  repeatOnDay: "On day {date}",
  repeatOnNth: "On the {nth} {day}",
  repeatPause: "Pause",
  repeatPausedTag: "Paused",
  repeatPickEndDate: "Set end date",
  repeatStop: "Stop repeating",
  repeatCustom: "Custom…",
  everyDay: "Every day",
  everyWeek: "Every week",
  everyTwoWeeks: "Every 2 weeks",
  everyMonth: "Every month",
  everyYear: "Every year",
  repeatTimes: "{count} times",
  repeatTimesLabel: "times",
  repeatUntil: "until {date}",
  repeatWeekdays: "Repeats every {days}",
  repeatWeekdaysEvery: "Repeats every {count} weeks on {days}",
  repeatSaveFailed: "Couldn't save that repeat. Try again.",
  nthFirst: "first",
  nthSecond: "second",
  nthThird: "third",
  nthFourth: "fourth",
  nthLast: "last",
  scopeBody: "This task repeats. Which ones should this apply to?",
  scopeTitle: "Repeating task",
  scopeThis: "This one",
  scopeFuture: "This and future",
  deleteScopeTitle: "Delete a repeating task",
  deleteScopeThis: "Delete this one",
  deleteScopeFuture: "Delete this and future",
  unitDay1: "day",
  unitDayN: "days",
  unitWeek1: "week",
  unitWeekN: "weeks",
  unitMonth1: "month",
  unitMonthN: "months",
  unitYear1: "year",
  unitYearN: "years",

  // #690 / #689 A, G: task numbers, references, links, views, quick add.
  refPickTitle: "Link to…",
  refPickDescription: "Pick a task, a customer or a conversation to refer to.",
  refSearch: "Search tasks, customers, conversations",
  refSearchTasks: "Search tasks by number or title",
  refLoading: "Searching…",
  refNothing: "Nothing found.",
  refTasks: "Tasks",
  refContacts: "Customers",
  refConversations: "Conversations",
  viewsNone: "No saved views yet.",
  links: "Links",
  linksAria: "Linked tasks",
  linkRemove: "Remove link",
  linkActionsAria: "What you can do with the link to {task}",
  linkFailed: "Could not change that link. Try again in a moment.",
  relBlockedBy: "Blocked by",
  relBlocks: "Blocks",
  relParent: "Part of",
  relSubTask: "Sub-tasks",
  linkedTasks: "Linked tasks",
  linkedHowMentioned: "Mentioned in a note",
  linkedHowPointsAt: "Refers to this",
} as const;

/**
 * Quebec French, vouvoiement throughout — the product speaks to the crew the
 * way a business speaks to a professional. Accents are spelled normally: the
 * GSM-7 restriction in packages/shared/src/locale.ts governs SMS bodies, which
 * are billed by the segment, and nothing on a web page is.
 *
 * A task is `une tâche`, so its adjectives are feminine throughout — "Ouverte",
 * "Terminée", "Non assignée". The board columns are plural because they name a
 * pile of them.
 */
export const tasksFr: Translated<typeof tasksEn> = {
  planner: "Planificateur",
  planWaitingOne: "1 tâche à planifier",
  planWaitingMany: "{count} tâches à planifier",
  planMoreTasks: "Les tâches à échéance la plus proche sont affichées.",
  planDue: "Échéance : {day}",
  planBook: "Planifier",
  planBookTask: "Planifier une tâche",
  planBookAll: "Tout planifier",
  planBookAllTitle: "Planifier toutes les tâches",
  planBookAllPeople: "Partager les tâches sans personne entre",
  planBookAllOne: "Planifier 1 visite",
  planBookAllMany: "Planifier {count} visites",
  planBookedAllOne: "1 visite planifiée.",
  planBookedAllMany: "{count} visites planifiées.",
  planNoRoom: "Pas de place dans ces deux semaines",
  planSameAgain: "{days}, comme la semaine d’avant",
  planWeekAfter: "{days}, la semaine d’après",
  planBookedLaterOne: "1 visite planifiée la semaine d’après.",
  planBookedLaterMany: "{count} visites planifiées la semaine d’après.",
  planBookedSomeLater: "{count} visites planifiées, dont {later} la semaine d’après.",
  planLastVisit: "Dernière visite : {day}",
  planBookedUntil: "Planifiée jusqu’au {day}",
  planTextBooked: "Aviser les clients de leur visite par texto",
  planBookAllAria: "Vérifiez les jours, les heures et les personnes, puis planifiez tout.",
  planBookOn: "Planifier {name} le {day}",
  planFormAria: "Choisissez qui, quels jours et à quelle heure.",
  planTaskPlaceholder: "Choisir ou ajouter une tâche",
  planTaskSearch: "Rechercher ou saisir une nouvelle tâche",
  planWho: "Qui",
  planDays: "Jours",
  planEarlier: "Jours précédents",
  planLater: "Jours suivants",
  planAddDay: "Ajouter un jour",
  planAddDayOrPerson: "Autre jour ou personne",
  planAddPerson: "Ajouter une personne",
  planMove: "Déplacer",
  planMoveDay: "Déplacer la journée",
  planMoveFrom: "Journée à déplacer",
  planDayBooked: "{day}, déjà planifié",
  planMoveVisits: "Déplacer les visites",
  planMoveDayTitle: "Déplacer le {day}",
  planMoveVisitsTitle: "Déplacer les visites de {name}",
  planMoveAria: "Choisissez les visites à déplacer, qui y va et le nouveau jour.",
  planWhose: "Visites de qui",
  planEverybody: "Tout le monde",
  planWhoGoes: "Qui y va",
  planGiveTo: "Donner à {name}",
  planNewTimes: "Nouveaux horaires",
  planWas: "Avant : {time}",
  planMoveNone: "Il ne reste rien à déplacer ce jour-là.",
  planTextCustomers: "Aviser les clients du changement par texto",
  planMoved: "Déplacé : {when}.",
  planGiven: "{name} a maintenant ces visites.",
  planFrom: "De",
  planTo: "À",
  planOpenTask: "Ouvrir la tâche",
  planRemove: "Retirer cette visite",
  planRemoveLater: "Retirer celle-ci et les suivantes",
  planRemoveAll: "Retirer les {count} visites",
  planBooked: "Planifié pour {when} avec {who}.",
  planBookedNobody: "Planifié pour {when}, sans personne pour le moment.",
  planNobody: "Personne pour le moment",
  planBookNobodyOn: "Planifier une tâche le {day}, sans personne pour le moment",
  planText: "Aviser {name} de cette visite par texto",
  planTextCustomer: "Aviser le client de cette visite par texto",
  planTheCustomer: "Le client",
  planTextToday: "{name} recevra un texto à {time}.",
  planTextTomorrow: "{name} recevra un texto demain à {time}.",
  planLaterToo: "Modifier aussi les visites suivantes",
  planEveryTime: "Pareil à chaque répétition.",
  planDayCount: "{count} jours",
  planRemoved: "Réservation retirée.",
  planOff: "Jour de congé",
  planOffDays: "En congé : {days}",
  planNotWorking: "Pas au travail : {names}",
  planNeverWorks: "Ne travaille pas",
  planNeedsLook: "À vérifier",
  planNothing: "Rien de planifié",
  planTimeOff: "Congés",
  planTimeOffTitle: "Congés de {name}",
  planTimeOffHint: "Choisissez un jour, ou le premier et le dernier.",
  planTimeOffSave: "Congé {days}",
  planTimeOffSaved: "Congé enregistré.",
  planTimeOffRemoved: "Congé retiré.",
  planTimeOffRemove: "Retirer {days}",
  planStillBookedOne: "1 visite est encore prévue.",
  planStillBookedMany: "{count} visites sont encore prévues.",
  planWeeklyHours: "Heures de la semaine",
  planHoursTitle: "Heures de {name}",
  planHoursAria: "Choisissez les jours et les heures de travail de cette personne.",
  planCompanyHours: "Utiliser les heures de l'entreprise",
  planPrevWeek: "Semaine précédente",
  planNextWeek: "Semaine suivante",
  planLoadFailed: "Le planificateur n'a pas pu se charger.",
  planWarnOverlap: "Chevauche {title}",
  planWarnOff: "Ne travaille pas ce jour-là",
  planWarnHours: "Hors des heures de travail",
  planWarnTravel: "Il manque {minutes} min pour s'y rendre",
  planWarnWindow: "Hors des disponibilités du client",
  // -------------------------------------------------------------------------
  // Shared task vocabulary.
  // -------------------------------------------------------------------------
  unassigned: "Non assignée",
  teammate: "Collègue",
  aTeammate: "Un collègue",
  assignee: "Responsable",
  statusOpen: "Ouverte",
  statusDone: "Terminée",
  overdue: "En retard",
  calendarHold: "Décision de calendrier requise",
  today: "Aujourd'hui",
  tomorrow: "Demain",
  onToday: "aujourd'hui",
  onTomorrow: "demain",
  thisWeek: "Cette semaine",
  nextWeek: "La semaine prochaine",
  later: "Plus tard",
  noDate: "Sans date",
  dueWhen: "Échéance : {when}",
  assign: "Assigner",
  markDone: "Marquer comme terminée",
  markNotDone: "Marquer comme non terminée",
  youSuffix: " (vous)",
  tasksLoadFailed:
    "Impossible de charger vos tâches. Vérifiez votre connexion et réessayez.",

  // -------------------------------------------------------------------------
  // La liste vide.
  // -------------------------------------------------------------------------
  emptyFiltered: "Aucune tâche ne correspond.",
  emptyTitle: "Aucune tâche ouverte.",
  emptyBody:
    "Ajoutez-en une avec Nouvelle tâche, ou à partir du texto d'un client, dans son menu ⋯.",

  // -------------------------------------------------------------------------
  // Nouvelle tâche (#689) : une tâche sans texto ni appel derrière.
  // -------------------------------------------------------------------------
  newTask: "Nouvelle tâche",
  newTaskTitleLabel: "Que faut-il faire ?",
  newTaskTitlePlaceholder: "Réparer l'évier de Maria demain à 9h",
  newTaskInThisConversation: "Liée à cette conversation",
  newTaskCreate: "Créer la tâche",
  newTaskCreating: "Création…",
  alreadyMade: "Déjà créé à partir d'ici :",
  alreadyATask: "C'est déjà une tâche.",
  newTaskCreated: "Tâche créée.",
  newTaskFailed: "Impossible de créer la tâche. Réessayez.",
  newTaskTitleRequired: "Donnez un titre à la tâche.",
  linkedConversation: "Ouvrir la conversation",

  pageTitle: "Tâches",

  // -------------------------------------------------------------------------
  // La barre de filtres.
  // -------------------------------------------------------------------------
  searchPlaceholder: "Rechercher des tâches",
  clearSearch: "Effacer la recherche",
  filter: "Filtrer",
  everyone: "Tout le monde",
  justMe: "Moi seulement",
  clearFilters: "Effacer les filtres",
  showAll: "Afficher toutes les tâches",

  // -------------------------------------------------------------------------
  // La barre de sélection.
  // -------------------------------------------------------------------------
  selectTasks: "Sélectionner des tâches",
  bulkMarkDone: "Terminer",
  selectAll: "Tout sélectionner ({count})",
  bulkMarkedDoneOne: "{count} tâche terminée",
  bulkMarkedDoneMany: "{count} tâches terminées",
  bulkMarkedNotDoneOne: "{count} tâche marquée non terminée",
  bulkMarkedNotDoneMany: "{count} tâches marquées non terminées",
  bulkAssignedOne: "{count} tâche assignée",
  bulkAssignedMany: "{count} tâches assignées",
  bulkPrioritySetOne: "Priorité définie pour {count} tâche",
  bulkPrioritySetMany: "Priorité définie pour {count} tâches",
  bulkLabelAddedOne: "{count} tâche étiquetée",
  bulkLabelAddedMany: "{count} tâches étiquetées",
  bulkLabelRemovedOne: "Étiquette retirée de {count} tâche",
  bulkLabelRemovedMany: "Étiquette retirée de {count} tâches",
  bulkDeletedOne: "{count} tâche supprimée",
  bulkDeletedMany: "{count} tâches supprimées",
  bulkFailed: "L'opération n'a pas abouti. Rien n'a été modifié.",

  // -------------------------------------------------------------------------
  // La liste.
  // -------------------------------------------------------------------------
  columnTask: "Tâche",
  selectRowAria: "Sélectionner {title}",
  loadingMore: "Chargement…",
  loadMore: "Afficher plus",
  showMore: "Afficher {count} de plus",
  showDone: "Afficher les tâches terminées",
  hideDone: "Masquer les tâches terminées",
  nothingDone: "Rien n'est encore terminé.",
  markedDone: "Tâche terminée.",
  directions: "Itinéraire",
  directionsFirst: "Itinéraire des {count} premières",

  // -------------------------------------------------------------------------
  // Les déplacements du menu d'une tâche.
  // -------------------------------------------------------------------------

  confirmed: "Confirmée",
  addCustomer: "Ajouter un client",
  searchCustomers: "Rechercher un client",
  noCustomerFound: "Aucun client trouvé.",
  removeCustomer: "Retirer le client",
  customerRemoved: "Client retiré",
  dueDate: "Échéance",
  addDueDate: "Ajouter une échéance",
  dueTime: "Heure",
  dueDone: "Terminé",
  removeDate: "Retirer la date",
  previousMonth: "Mois précédent",
  nextMonth: "Mois suivant",
  addAddress: "Ajouter une adresse",
  details: "Détails",
  addDetails: "Ajouter des détails",
  checklist: "Liste de contrôle",
  checklistAdd: "Ajouter un élément",
  checklistProgress: "{done} sur {total} de fait",
  checklistRemove: "Retirer {item}",
  checklistRemoved: "Élément retiré",
  assignSomeone: "Assigner quelqu'un",
  label: "Étiquette",
  bookedWhen: "Planifiée : {when}",
  bookAgain: "Planifier de nouveau",
  bookTime: "Planifier une visite",
  addMore: "Plus",
  linkTask: "Lier à une autre tâche",
  customerConfirmed: "Confirmée par le client",
  tellMeOfChanges: "M'aviser des changements",
  following: "Tâche suivie",
  repeatTextCustomer: "Envoyer un texto à {name} avant chaque visite",
  repeatTextEveryVisit: "Envoyer un texto au client avant chaque visite",
  correctionQueued: "{name} sera avisé du changement d’horaire.",
  correctionQueuedAnonymous: "Le client sera avisé du changement d’horaire.",
  correctionEdit: "Modifier le texto",
  correctionCancel: "Ne pas envoyer",

  // -------------------------------------------------------------------------
  // Le panneau de détails.
  // -------------------------------------------------------------------------
  detailNotFound: "Cette tâche n'existe pas ou a été supprimée.",
  detailLoadFailed: "Impossible de charger cette tâche.",
  titleAria: "Titre de la tâche",
  actionsAria: "Actions de la tâche",
  markDoneAction: "Terminer",
  followedToast: "Vous saurez quand cette tâche change.",
  unfollowedToast: "Vous ne recevrez plus de mises à jour sur cette tâche.",
  followFailed: "Impossible de modifier. Réessayez.",
  deleteTask: "Supprimer la tâche",
  doneNeedsAccessTitle:
    "Marquer cette tâche comme terminée exige l'accès à la conversation " +
    "d'origine",
  noAccessNotice:
    "Ses messages et ses notes sont masqués, car vous n'avez pas accès à son numéro.",
  sourceMessageAria: "Message d'origine",
  sourcePhotoOnly: "Une photo",
  linkFromText: "À partir d'un texto de {name}",
  linkFromTextUnnamed: "À partir d'un texto",
  linkFromCall: "À partir d'un appel avec {name}",
  linkNote: "Mentionnée dans une note",
  sourceCallAria: "Appel d'origine",
  callTalkTime: "Appel de {duration}",
  remindCustomer: "Rappeler au client",
  remindersNoneQueued: "Aucun rappel n’est prévu.",
  remindersQueued: "Prochain rappel prévu {when}.",
  remindersSent: "Un rappel a été envoyé.",
  remindersHeld: "Un rappel est en attente.",
  attachments: "Photos et fichiers",
  addedPhoto: "A ajouté une photo",
  addedPhotos: "A ajouté {count} photos",
  addedFile: "A ajouté un fichier",
  addedFiles: "A ajouté {count} fichiers",
  activity: "Activité",
  deleteConfirmTitle: "Supprimer cette tâche ?",
  deleteConfirmBody:
    "Cette tâche contient {summary}. La supprimer retire la tâche et son " +
    "activité pour tout le monde. Cette action est irréversible.",
  attachFilesAria: "Joindre des fichiers à cette note",
  notePlaceholder: "Ajouter une note",
  notePost: "Publier",
  noteFileFailed:
    "Votre note est publiée, mais un fichier n'a pas été téléversé. " +
    "Envoyez-le de nouveau.",
  noteFilesFailed:
    "Votre note est publiée, mais {count} fichiers n'ont pas été téléversés. " +
    "Envoyez-les de nouveau.",
  address: "Adresse",
  addrFromMessage: "D'après le message",
  addrFromContact: "D'après le client",
  addrFromAreaCode: "Déduite de l'indicatif régional",
  renameFailed: "Impossible de renommer cette tâche.",
  descriptionSaveFailed: "Impossible d'enregistrer la description.",
  reassignFailed: "Impossible de réassigner cette tâche.",
  assigneesAria: "Assignée à {names}",
  assigneeMoreChip: "+{count}",
  assigneesNameAndMore: "{name} et {count} de plus",
  assigneesMax: "Une tâche peut avoir jusqu'à {max} personnes.",
  bulkAssignApply: "Ajouter aux tâches",
  bulkAssignHint: "Les personnes choisies sont ajoutées à chaque tâche sélectionnée. Personne n'est retiré.",
  dueChangeFailed: "Impossible de modifier la date d'échéance.",
  deleted: "Tâche supprimée.",
  deleteFailed: "Impossible de supprimer cette tâche.",
  updateFailed: "Impossible de mettre à jour cette tâche.",
  addressSaveFailed: "Impossible d'enregistrer l'adresse.",
  notePostFailed: "Impossible de publier votre note.",

  // -------------------------------------------------------------------------
  // Le tiroir et la page autonome.
  // -------------------------------------------------------------------------
  drawerTitle: "Détails de la tâche",
  drawerDescription:
    "Modifiez la tâche, consultez son activité et ajoutez une note.",
  backToTasks: "Retour aux tâches",

  // -------------------------------------------------------------------------
  // Les modifications rapides sur une ligne.
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Partager les photos d'une tâche.
  // -------------------------------------------------------------------------
  sendPhotosTo: "Envoyer les photos à {name}",
  sendPhotosToCustomer: "Envoyer les photos au client",
  photosSending: "Envoi…",
  photosSent: "Photos envoyées.",
  photosSendFailed: "Impossible d'envoyer les photos. Réessayez.",
  photosLabelFailed: "Impossible d'enregistrer. Réessayez.",
  shareLinkFailed: "Impossible de créer ce lien. Réessayez.",
  shareLinkCopied: "Lien copié.",
  shareLinkSelectToCopy: "Sélectionnez le lien et copiez-le.",
  shareLinkOff: "Le lien vers les photos ne s'ouvre plus.",
  shareLinkOffFailed: "Impossible de désactiver ce lien. Réessayez.",
  photosNotDelivered: "Les photos n'ont pas été remises.",
  photosTextedTo: "Envoyées à {name}",
  photosTexted: "Envoyées au client",
  shareCopy: "Copier le lien",
  shareTurnOff: "Arrêter le partage",
  shareMoreAria: "Autres façons de partager",

  // -------------------------------------------------------------------------
  // Exporter le travail.
  // -------------------------------------------------------------------------
  exportList: "Exporter cette liste",
  exportListNote:
    "Télécharge un tableur des tâches de cette vue, avec les filtres que vous avez réglés.",
  exportDownloadFailed: "L'export n'a pas pu être téléchargé. Réessayez.",

  // -------------------------------------------------------------------------
  // Ce que disent les écritures quand elles reculent.
  // -------------------------------------------------------------------------
  doneNeedsAccessToast:
    "Marquer cette tâche comme terminée exige l'accès à la conversation " +
    "d'origine.",
  moveFailed: "Impossible de déplacer cette tâche. Réessayez.",
  rescheduleFailed: "Impossible de replanifier cette tâche. Réessayez.",
  remindersOffToast:
    "Rappels désactivés pour cette tâche. Tout ce qui était en file d'attente " +
    "a été annulé.",
  remindersOnToast: "Rappels réactivés pour cette tâche.",
  remindersChangeFailed: "Impossible de modifier cela. Réessayez.",

  // -------------------------------------------------------------------------
  // Ce que porte une tâche, nommé dans la confirmation de suppression.
  // -------------------------------------------------------------------------
  deleteSummaryANote: "une note",
  deleteSummaryNotes: "{count} notes",
  deleteSummaryAFile: "un fichier",
  deleteSummaryFiles: "{count} fichiers",
  deleteSummaryAnd: "{first} et {second}",

  // -------------------------------------------------------------------------
  // Les phrases d'activité task_*.
  // -------------------------------------------------------------------------
  eventCreated: "{by} a transformé ceci en tâche",
  eventUnassigned: "{by} a retiré l'assignation de cette tâche",
  eventAssigned: "{by} a assigné ceci à {name}",
  eventReassigned: "{by} a réassigné cette tâche",
  eventDueCleared: "{by} a effacé la date d'échéance",
  eventDueSet: "{by} a fixé la date d'échéance au {due}",
  eventDeleted: "{by} a supprimé cette tâche",
  eventAttachmentAdded: "{by} a joint un fichier",
  eventAttachmentRemoved: "{by} a retiré un fichier",

  // -------------------------------------------------------------------------
  // L'historique et les commentaires d'une tâche (#689).
  // -------------------------------------------------------------------------
  commentAria: "Commenter cette tâche",
  commentEdited: "modifié",
  commentEdit: "Modifier",
  commentDelete: "Supprimer",
  commentSave: "Enregistrer",
  commentActionsAria: "Modifier cette note",
  commentSaveFailed: "Impossible d'enregistrer votre modification.",
  commentDeleteFailed: "Impossible de supprimer le commentaire.",

  // -------------------------------------------------------------------------
  // /scheduled — tout ce que l'espace de travail a mis en file.
  // -------------------------------------------------------------------------
  scheduledTitle: "Programmés",
  scheduledOneWaiting: "1 texto en attente",
  scheduledManyWaiting: "{count} textos en attente",
  scheduledLoadFailed: "Impossible de charger ce qui est programmé.",
  scheduledEmptyHint: "Tout ce que vous programmez apparaît ici.",
  scheduledNeedsYou: "Nécessite votre attention",
  scheduledGoingOut: "À envoyer",
  scheduledWaiting: "En attente",
  // #693 priority, labels and repeating tasks.
  priority: "Priorité",
  priorityUrgent: "Urgente",
  priorityHigh: "Élevée",
  priorityNormal: "Normale",
  priorityLow: "Basse",
  priorityNone: "Aucune",
  labels: "Étiquettes",
  addLabel: "Ajouter une étiquette",
  addOrCreateLabel: "Ajouter ou créer une étiquette",
  createLabelNamed: "Créer « {name} »",
  labelMore: "+{count}",
  labelRemoveAria: "Retirer l'étiquette {name}",
  labelAddFailed: "Impossible d'ajouter cette étiquette. Réessayez.",
  labelRemoveFailed: "Impossible de retirer cette étiquette. Réessayez.",
  bulkSetPriority: "Définir la priorité",
  repeat: "Répéter",
  repeats: "Se répète",
  repeatDays: "Jours",
  repeatAfterDone: "Se répète {count} {unit} après avoir été terminée",
  repeatApply: "Appliquer",
  repeatEnded: "Récurrence terminée",
  repeatEnds: "Fin",
  repeatEndsAfter: "Après un nombre de fois",
  repeatEndsNever: "Jamais",
  repeatEndsOn: "À une date",
  repeatEvery1: "Se répète chaque {unit}",
  repeatEveryN: "Se répète aux {count} {unit}",
  repeatEveryLabel: "Intervalle",
  repeatEveryMin: "Le nombre doit être d'au moins 1.",
  repeatKindAfterDone: "Après sa fin",
  repeatKindSchedule: "Selon un horaire",
  repeatMonthDay: "Se répète le {date} de chaque mois",
  repeatMonthDayEvery: "Se répète le {date} aux {count} mois",
  repeatNeedsEndDate: "Choisissez une date de fin.",
  repeatNoYearly: "« Après sa fin » ne peut pas se répéter chaque année.",
  repeatNthMonthly: "Se répète le {nth} {day} de chaque mois",
  repeatNthMonthlyEvery: "Se répète le {nth} {day} aux {count} mois",
  repeatOnDay: "Le {date}",
  repeatOnNth: "Le {nth} {day}",
  repeatPause: "Mettre en pause",
  repeatPausedTag: "En pause",
  repeatPickEndDate: "Fixer la date de fin",
  repeatStop: "Arrêter la récurrence",
  repeatCustom: "Personnaliser…",
  everyDay: "Chaque jour",
  everyWeek: "Chaque semaine",
  everyTwoWeeks: "Toutes les 2 semaines",
  everyMonth: "Chaque mois",
  everyYear: "Chaque année",
  repeatTimes: "{count} fois",
  repeatTimesLabel: "fois",
  repeatUntil: "jusqu'au {date}",
  repeatWeekdays: "Se répète chaque {days}",
  repeatWeekdaysEvery: "Se répète aux {count} semaines, {days}",
  repeatSaveFailed: "Impossible d'enregistrer cette récurrence. Réessayez.",
  nthFirst: "premier",
  nthSecond: "deuxième",
  nthThird: "troisième",
  nthFourth: "quatrième",
  nthLast: "dernier",
  scopeBody: "Cette tâche se répète. À lesquelles cela s'applique-t-il ?",
  scopeTitle: "Tâche récurrente",
  scopeThis: "Celle-ci seulement",
  scopeFuture: "Celle-ci et les suivantes",
  deleteScopeTitle: "Supprimer une tâche récurrente",
  deleteScopeThis: "Supprimer celle-ci",
  deleteScopeFuture: "Supprimer celle-ci et les suivantes",
  unitDay1: "jour",
  unitDayN: "jours",
  unitWeek1: "semaine",
  unitWeekN: "semaines",
  unitMonth1: "mois",
  unitMonthN: "mois",
  unitYear1: "an",
  unitYearN: "ans",

  // #690 / #689 A, G: task numbers, references, links, views, quick add.
  refPickTitle: "Lier à…",
  refPickDescription: "Choisissez une tâche, un client ou une conversation.",
  refSearch: "Chercher tâches, clients, conversations",
  refSearchTasks: "Chercher une tâche par numéro ou titre",
  refLoading: "Recherche…",
  refNothing: "Aucun résultat.",
  refTasks: "Tâches",
  refContacts: "Clients",
  refConversations: "Conversations",
  viewsNone: "Aucune vue enregistrée.",
  links: "Liens",
  linksAria: "Tâches liées",
  linkRemove: "Retirer le lien",
  linkActionsAria: "Ce que vous pouvez faire avec le lien vers {task}",
  linkFailed: "Impossible de modifier ce lien. Réessayez dans un moment.",
  relBlockedBy: "Bloquée par",
  relBlocks: "Bloque",
  relParent: "Fait partie de",
  relSubTask: "Sous-tâches",
  linkedTasks: "Tâches liées",
  linkedHowMentioned: "Mentionnée dans une note",
  linkedHowPointsAt: "Y fait référence",
};
