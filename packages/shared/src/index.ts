export {
  CAPABILITIES,
  ASSIGNABLE_ROLES,
  type AssignableRole,
  MEMBER_ROLES,
  capabilitiesOf,
  roleHasCapability,
  roleSatisfiesRank,
  type Capability,
  type MemberRole,
} from "./capabilities";

export { callsStillComeIn } from "./calls-come-in";

export {
  canSeeSettingsSection,
  settingsSectionCapability,
  visibleSettingsSections,
  type SettingsSectionId,
} from "./settings-visibility";

export {
  inSettingsGroupOrder,
  SETTINGS_GROUPS,
  settingsGroupOf,
  type SettingsGroupId,
} from "./settings-groups";

export {
  normalizeSettingsQuery,
  searchSettings,
  SETTINGS_INDEX,
  type SettingsClient,
  type SettingsIndexEntry,
  type SettingsSearchLocale,
  type SettingsSearchResult,
} from "./settings-search";

export { shouldShowOrientation } from "./member-orientation";

export {
  handoverPromptCancelLabel,
  handoverPromptHeadline,
  handoverPromptIsUrgent,
  viewerHandoverPrompt,
  type HandoverPromptKey,
  type HandoverPromptKind,
  type SayHandover,
  type HandoverViewer,
} from "./handover";

export {
  extraNumberBlockedReason,
  canBuyExtraNumber,
  EXTRA_NUMBER_CURRENCY,
  EXTRA_NUMBER_MONTHLY_CENTS,
  STARTER_MAX_TOTAL_NUMBERS,
  type ExtraNumberEligibility,
  type ExtraNumberPlan,
  type NumberCountry,
  type ExtraNumberKey,
  type SayExtraNumber,
} from "./extra-numbers";

export {
  registrationStage,
  registrationProgress,
  isWaitingOnRegistration,
  type RegistrationStage,
  type RegistrationProgress,
  type RegistrationSnapshot,
  type RegistrationSnapshotRow,
} from "./registration-progress";

export {
  classifySendFailure,
  failureReasonOf,
  sendFailureAction,
  isCarrierFailureReason,
  isRetryableFailure,
  type CarrierFailureReason,
} from "./carrier-failure";

export {
  versionKey,
  isOlderThan,
  updateRequirement,
  type AppReleasePolicy,
  type UpdateRequirement,
} from "./app-version";

export {
  ERROR_CODES,
  ERROR_CODE_STATUS,
  INTERNAL_ERROR_CODE,
  INTERNAL_ERROR_STATUS,
  type ApiErrorCode,
  type ErrorCode,
  type ErrorEnvelope,
} from "./error-codes";

export {
  NANP_AREA_CODES,
  lookupAreaCode,
  isUsCaDestination,
  isTollFreeDestination,
  isReachableDestination,
  emergencyOrServiceCode,
  normalizeNanpInput,
  plainPhoneInput,
  messagePhones,
  destinationLocalHour,
  formatNanpNumber,
  localHourInZone,
  NANP_TIMEZONES,
  type MessagePhone,
  type NanpCountry,
  type NanpEntry,
  type NanpGeographicEntry,
  type NanpNonGeographicEntry,
} from "./nanp";

export {
  estimateSegments,
  GSM7_SINGLE_SEGMENT_UNITS,
  GSM7_CONCAT_SEGMENT_UNITS,
  UCS2_SINGLE_SEGMENT_UNITS,
  UCS2_CONCAT_SEGMENT_UNITS,
  type SegmentEstimate,
  type SmsEncoding,
} from "./segments";

export {
  applyMergeFields,
  hasMergeFields,
  hasServerOnlyTokens,
  mergeFieldsNeeded,
  nameMergeFields,
  SERVER_ONLY_TOKENS,
  SERVER_ONLY_TOKENS_NOTE,
  MERGE_FIELD_SAMPLES,
  MERGE_FIELD_TOKENS,
  MERGE_FIELD_VARIABLES,
  messageFromBox,
  messageInBox,
  messageWords,
  type MergeFieldNameKey,
  type MergeFieldToken,
  type MergeFieldValues,
  type MessageWords,
} from "./merge-fields";

export {
  DEFAULT_MCTB_MESSAGE,
  effectiveMctbMessage,
  type EffectiveMctbMessage,
} from "./mctb";

export {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_VIDEO_TYPES,
  attachmentAcceptList,
  isAllowedImageType,
  isAllowedVideoType,
} from "./attachment-types";

export {
  METERED_ORIGINAL_HINT,
  WIFI_ONLY_DESCRIPTION,
  WIFI_ONLY_LABEL,
  mayFetchMedia,
  type ConnectionKind,
  type MediaFetchInput,
  type MeteredMediaKey,
} from "./metered-media";

export {
  REALTIME_BACKGROUND_GRACE_MS,
  realtimeDropDelayMs,
  shouldHoldRealtime,
  type AppVisibility,
  type RealtimeLifecycleInput,
} from "./realtime-lifecycle";

export {
  MAX_PREVIEW_BYTES,
  MAX_PREVIEW_FRACTION,
  PREVIEW_JPEG_QUALITY,
  PREVIEW_MAX_EDGE,
  PREVIEW_WORTH_IT_BYTES,
  previewDimensions,
  previewIsUseful,
  previewWorthHaving,
} from "./attachment-preview";

export {
  IDENTIFICATION_SUFFIX_TEMPLATE,
  appendIdentification,
  appendIdentificationSuffix,
  identificationSuffix,
  pendingIdentificationSuffix,
  shouldIdentify,
} from "./first-message-identification";

export {
  MMS_OUTBOUND_MEDIA_TYPES,
  MMS_MAX_MEDIA_BYTES,
  MMS_MAX_MEDIA_ITEMS,
  MMS_PHOTO_LONG_EDGE,
  MMS_PHOTO_QUALITIES,
  MMS_PHOTO_RESIZE_ROUNDS,
  MMS_TYPE_ALIASES,
  canonicalMmsType,
  isMmsMediaType,
  mmsMediaTypeForFile,
  mmsMediaKind,
  mmsFileExtension,
  type MmsMediaType,
  type MmsMediaKind,
} from "./mms";
export {
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_TTL_MS,
  TYPING_THROTTLE_MS,
  TYPING_TTL_MS,
  presenceFor,
  presenceLabel,
  readPresenceState,
  type PresenceEntry,
  type Viewer,
} from "./presence";

export {
  WEEKDAYS,
  parseHhmm,
  isValidBusinessHours,
  companyLocalMoment,
  formatZonedStamp,
  hasBusinessHours,
  isAfterHours,
  type Weekday,
  type DayHours,
  type BusinessHours,
  // #402: date exceptions over the weekly loop — Christmas is not a working
  // Thursday, and only the owner can say which dates are which.
  closureReason,
  companyLocalDate,
  exceptionFor,
  isValidHoursExceptions,
  type HoursException,
} from "./business-hours";

// #278: the same clock, asked forwards. "We're closed" is not an answer; "we're
// back Monday at 8" is, and the shop already told us.
export { nextOpening, spokenTime, type NextOpening } from "./next-opening";

export {
  TEN_DLC_CEILINGS,
  TEN_DLC_CEILINGS_VERIFIED_ON,
  TEN_DLC_CEILINGS_RECHECK_AFTER,
  CARRIER_CEILING_WARN_FRACTION,
  carrierThroughputCopy,
  dailyCeiling,
  approachingCarrierCeiling,
  type CarrierThroughputCopyKey,
  type TenDlcUseCase,
  type TierCeiling,
  type CarrierCeiling,
} from "./carrier-throughput";

// #408: the check that stops two techs answering the same customer thirty
// seconds apart. Pure, so web and the API agree, and hand-ported to Kotlin and
// Swift — a warning that exists only on web protects nobody in a truck.
export {
  duplicateReplyPrompt,
  duplicateReplyWarning,
  type DuplicateReplyInput,
  type DuplicateReplyWarning,
  type DuplicateReplyKey,
  type SayDuplicateReply,
} from "./duplicate-reply";

export {
  PLAN_NUMBERS,
  PLAN_SEATS,
  seatLimit,
  canUpgradeSeats,
  seatUsage,
  type SeatPlan,
  type SeatUsage,
} from "./seats";

export {
  CANCELLATION_GRACE_DAYS,
  CANCELLATION_REASON_CODES,
  cancellationOffer,
  isCancellationReasonCode,
  isWithinCancellationGrace,
  numberReleaseAt,
  type CancellationOffer,
  type CancellationOfferAction,
  type CancellationOfferInput,
  type CancellationOfferPhase,
  type CancellationReasonCode,
} from "./cancellation-offers";

export {
  AI_DISCLOSURES,
  AI_INFERENCE_LOCATION_RECHECK_AFTER,
  AI_INFERENCE_LOCATION_SOURCE,
  AI_INFERENCE_LOCATION_STATEMENT,
  AI_INFERENCE_LOCATION_VERIFIED_ON,
  AI_INFERENCE_RETENTION_STATEMENT,
  AI_TRAINING_STATEMENT,
  AI_VENDOR_NAMES,
  aiModelsByVendor,
  type AiDisclosure,
  type AiDisclosureKey,
  type AiDisclosureStatementKey,
} from "./ai-disclosure";

export {
  DELETION_GAPS,
  DELETION_GRACE_DAYS,
  type DeletionGap,
} from "./deletion-promises";

export {
  numberAccessIsRestricted,
  numberAccessChoices,
  numberAccessIsChosen,
  numberAccessLevelLabel,
  numberAccessReason,
  // #286: the same seven clauses, read by the person they are about.
  numberAccessSelfNote,
  type NumberAccessViewer,
  sortNumberAccessExplanations,
  type NumberAccessDecidedBy,
  type NumberAccessExplanation,
  type NumberAccessLevel,
} from "./number-access-explained";

export {
  hasVoicemailIntake,
  voicemailTaskDraft,
  type VoicemailTaskDraft,
  voicemailIntakeLines,
  VOICEMAIL_INTAKE_SOURCE_LABEL,
  type VoicemailIntake,
  type VoicemailIntakeLine,
  type VoicemailIntakeKey,
} from "./voicemail-intake";

/**
 * #247 — when a thread has earned a catch-up, and what the three sections are
 * called. One rule and one set of headings, because the server decides whether
 * to spend and the clients decide whether to offer, and those two must be the
 * same decision.
 */
export {
  isThreadSummarySection,
  shouldOfferThreadSummary,
  THREAD_SUMMARY_ATTRIBUTION,
  THREAD_SUMMARY_IDLE_DAYS,
  THREAD_SUMMARY_IDLE_MIN_MESSAGES,
  THREAD_SUMMARY_IDLE_MS,
  THREAD_SUMMARY_MIN_MESSAGES,
  THREAD_SUMMARY_SECTION_IDS,
  THREAD_SUMMARY_SECTIONS,
  type ThreadSummaryKey,
  type ThreadSummaryOffer,
  type ThreadSummarySection,
} from "./thread-summary";

/**
 * #312: the legal entity and mailing address, read by BOTH the marketing site's
 * identity surfaces and the Worker that has to print an address in a commercial
 * email footer. One fact, one place, so the two cannot disagree.
 */
export {
  LEGAL_ENTITY_NAME,
  MAILING_ADDRESS,
  hasBusinessIdentity,
} from "./business-identity";

export {
  LEAD_CHASE_WIDEN_MINUTES,
  LEAD_CHASE_RUNGS,
  leadChaseNotification,
  type LeadChaseRung,
} from "./lead-chase";

export {
  contactFileDelimiter,
  contactFileText,
  vcardLines,
  vcardValue,
  type VCardLine,
} from "./contact-files";

export {
  CONTACT_IMPORT_COLUMN_SAMPLE_LIMIT,
  CONTACT_IMPORT_COLUMN_VALUE_CEILING,
  contactImportAllColumnValues,
  contactImportColumnCount,
  contactImportColumnSamples,
  detectContactColumns,
  FLAG_FALSE_SPELLINGS,
  FLAG_TRUE_SPELLINGS,
  joinContactName,
  normalizeContactHeader,
  readContactFlag,
  unreadableFlagValues,
  type ContactImportColumnValues,
  type ContactImportField,
  type ContactImportMapping,
} from "./contact-import-headers";

export {
  CONTACT_IMPORT_COLUMN_FIELD,
  CONTACT_IMPORT_CONSENT_FIELD,
  CONTACT_IMPORT_CONSENT_REFUSED_NOTE,
  CONTACT_IMPORT_CONSENT_REQUIRED,
  CONTACT_IMPORT_CONSENT_VALUE,
  CONTACT_IMPORT_ERROR_MESSAGE_KEYS,
  CONTACT_IMPORT_IGNORE,
  CONTACT_IMPORT_MAX_BYTES,
  CONTACT_IMPORT_MAX_ROWS,
  CONTACT_IMPORT_SHOW_FEWER_VALUES_KEY,
  type ContactImportValuesKey,
  type SayValuesKey,
  CONTACT_IMPORT_UNREADABLE_ENCODING,
  CONTACT_IMPORT_VCARD_PROPERTY_FIELD,
  canImportVCardProperty,
  contactImportColumnMismatchMessage,
  contactImportConsentRefusedReason,
  contactImportHiddenValuesLabel,
  contactImportPhone,
  contactImportShowAllValuesLabel,
  contactImportUndeclaredColumnsMessage,
  contactImportUndeclaredColumnsReference,
  contactImportUndeclaredPropertiesMessage,
  contactImportUndeclaredPropertiesReference,
  contactImportUnreadableFlagMessage,
  contactImportUnreadableFlagReference,
  contactImportUnterminatedQuoteMessage,
  contactImportValueCeilingNote,
  contactImportVCardMergedCardMessage,
  contactImportVCardNamelessPropertyMessage,
  defaultContactImportColumns,
  formatContactImportColumn,
  formatVCardProperty,
  mappingFromDeclarations,
  parseContactImportColumn,
  parseVCardProperty,
  vcardParameterProperty,
  VCARD_IMPORT_MAX_BYTES,
  VCARD_IMPORT_MAX_CARDS,
  VCARD_MAPPED_PROPERTIES,
  type ContactImportColumnAction,
  type ContactImportColumnDeclaration,
  type ContactImportColumnGuess,
  type ContactImportErrorMessageKey,
  type ContactImportErrorReference,
  type VCardPropertyAction,
  type VCardPropertyDeclaration,
} from "./contact-import";

export {
  CARRIER_OPT_OUT_ERROR_CODE,
  GENERIC_SEND_FAILURE_KEY,
  SEND_FAILURE_MESSAGE_KEYS,
  type SendFailureMessageKey,
  sendFailureMessageKey,
} from "./send-failures";

export {
  CARRIER_REPLY_KEYWORDS,
  DEFAULT_EMERGENCY_MESSAGE,
  EMERGENCY_KEYWORDS,
  EMERGENCY_SAFETY_LINE,
  awayEmergencyNotice,
  effectiveEmergencyKeywords,
  effectiveEmergencyMessage,
  emergencyKeywordError,
  emergencyReplyBody,
  isEmergencyKeyword,
  isValidEmergencyKeyword,
  mentionsEmergencyKeyword,
  unrecognizedReplyKeyword,
} from "./emergency";
export type {
  AwayEmergencyNotice,
  EffectiveEmergencyMessage,
  EmergencyCopyKey,
  SayEmergency,
} from "./emergency";

export {
  DEFAULT_AWAY_MESSAGE,
  effectiveAwayMessage,
} from "./away";
export type { EffectiveAwayMessage } from "./away";

export {
  WEBHOOK_AUTO_DISABLE_AFTER_CONSECUTIVE_FAILURES,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_ENDPOINT_CAP,
  WEBHOOK_EVENT_HEADER,
  WEBHOOK_EVENT_SCOPE,
  WEBHOOK_EVENT_TYPES,
  missingWebhookScopes,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_PING_EVENT,
  WEBHOOK_RETRY_SCHEDULE_SECONDS,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMEOUT_MS,
  WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  isDeliverableWebhookUrl,
  isOurOwnHost,
  isWebhookEventType,
  parseWebhookSignatureHeader,
  webhookEventLabelKey,
  webhookRetryDelaySeconds,
  webhookSignatureHeader,
  webhookSignaturePayload,
  webhookUrlRejection,
  webhookUrlRejectionKey,
} from "./webhook-events";
export type { WebhookEventType, WebhookUrlRejection } from "./webhook-events";

export {
  API_KEY_CAP,
  API_KEY_DISPLAY_CHARS,
  API_KEY_PREFIX,
  API_KEY_REQUESTS_PER_MINUTE,
  API_KEY_SCOPES,
  API_KEY_SECRET_BYTES,
  PUBLIC_API_BASE,
  PUBLIC_API_VERSION,
  PUBLIC_API_VERSION_HEADER,
  apiKeyAllows,
  apiKeyScopeLabelKey,
  isApiKeyScope,
} from "./api-keys";
export type { ApiKeyScope } from "./api-keys";
export {
  APP_LIMITS,
  appLimit,
  appLimitProblems,
  EDGE_STEPS_PER_MINUTE,
  effectiveAppLimit,
} from "./app-limits";
export type { AppLimit, AppLimitId, EffectiveAppLimit } from "./app-limits";
export {
  APP_NEVER,
  APP_SCOPE_KINDS,
  APP_SCOPES,
  appMayHold,
  appScopeKind,
  appScopeProblems,
  grantableAppScopes,
  PERSON_APP_DRAFT_SCOPE,
} from "./app-scopes";
export type { AppHolder, AppScopeKind, AppScopeRow } from "./app-scopes";
export {
  appNameSkeleton,
  isReservedAppName,
  REGISTERED_APPS,
  registeredApp,
  registeredAppOfId,
  registeredAppProblems,
  registeredAppRedirects,
  registeredAppsOffered,
  registeredAppWebhookHost,
  RESERVED_APP_NAMES,
  reservedAppNameProblems,
} from "./registered-apps";
export type { OfferedApp, RegisteredApp, ReservedAppName } from "./registered-apps";

export {
  SUPPORT_EMAIL,
  SUPPORT_FIX_PROMISE_KEY,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_TOPICS,
} from "./support";
export type { SayKey, SupportTopic } from "./support";

export {
  looksLikeOptOut,
  OPT_OUT_HINT_CARRIER_KEYWORDS,
} from "./opt-out-language";

// #239 — how a response time reads. One phrasing for four surfaces.
export {
  formatResponseTime,
  responseArcDirection,
  RESPONSE_ARC_MIN_SECONDS,
  RESPONSE_BASELINE_DEFINITION_VERSION,
  RESPONSE_BASELINE_MIN_DAYS,
  RESPONSE_BASELINE_MAX_DAYS,
  RESPONSE_BASELINE_MIN_ANSWERS,
} from "./response-time";
export type { MissedCallerTotals, ResponseBaselineProgress } from "./response-time";

// #352 — a carrier rejection, in words the customer can act on. One catalogue
// for registration and porting, because #352 asked for exactly that rather
// than two inventions of the same idea.
export {
  explainRejection,
  explainTextingFailure,
  needsHumanHelp,
  readRejection,
  REJECTIONS_BEFORE_HELP,
  RESUBMISSION_WAIT_KEY,
} from "./rejection-guidance";
export type {
  RejectionDomain,
  RejectionGuidance,
  RejectionMessageKey,
  RejectionReading,
} from "./rejection-guidance";

// #613 — which https paths the native apps may take from the browser. Served
// in two grammars and checked against both routers, because the claim is total:
// a path an app cannot render is a tap with no error and no way back.
// #245 — RFC 5545 serialisation for the per-member schedule feed. The three
// rules that actually break a subscription (escaping, octet folding, CRLF) live
// here with tests, because the failure mode is silence in software we do not
// control.
export { buildIcs, icsDate, icsEscape, icsFold } from "./ics";
export type { IcsCalendar, IcsEvent } from "./ics";

export {
  ANDROID_APP_LINK_PATHS,
  APP_LINK_HOST,
  APP_LINK_SEGMENTS,
  APPLE_APP_LINK_COMPONENTS,
} from "./app-links";
export type { AppLinkSegment } from "./app-links";
export { ANDROID_CERTIFICATES, APPLE_APP_IDS, offersPasskeys } from "./our-apps";

// #293 — when "later" is. One ladder of presets, resolved in the device's own
// clock (#292), so a snooze set on a phone means the same instant as the same
// tap on a laptop.
export {
  daysUntilNextMonday,
  FOLLOW_UP_PRESET_LABELS,
  followUpPresets,
  laterKind,
  laterPresets,
  isSnoozeTargetValid,
  SNOOZE_AFTERNOON_HOUR,
  SNOOZE_EVENING_HOUR,
  SNOOZE_MAX_DAYS,
  SNOOZE_MIN_LEAD_MS,
  SNOOZE_NOTE_MAX,
  SNOOZE_MORNING_HOUR,
  SNOOZE_PRESET_LABELS,
  snoozePresets,
  snoozeReturnShape,
} from "./snooze";
export type {
  DeferralKind,
  FollowUpPreset,
  FollowUpPresetId,
  SnoozePreset,
  SnoozePresetId,
  SnoozeReturnShape,
} from "./snooze";

export {
  MAX_DIALER_MATCHES,
  MIN_NAME_DIGITS,
  MIN_NUMBER_DIGITS,
  bestDialerMatch,
  nationalDigits,
  rankDialerCandidates,
  scoreDialerCandidate,
  t9Words,
} from "./dialer";
export type { DialerCandidate, DialerMatch, DialerSource } from "./dialer";

export {
  INBOX_FILTER_DIMENSIONS,
  activeInboxFilters,
  hasSecondaryInboxFilters,
  isInboxFiltered,
} from "./inbox-filters";
export type {
  InboxFilterDimension,
  InboxFilterState,
} from "./inbox-filters";

export { URGENT_BADGE_LABEL, isFlaggedUrgent } from "./emergency-flag";
export type { EmergencyFlagFields } from "./emergency-flag";

export {
  MIN_DEVICE_QUERY,
  deviceContactMatches,
  filterDeviceContacts,
} from "./device-contacts";
export type { DeviceContactListRow } from "./device-contacts";

export {
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  REFERRAL_REWARDS_PER_YEAR,
  REFERRAL_STAY_DAYS,
  decideReferral,
  isReferralCode,
  mintReferralCode,
  normalizeReferralCode,
  referralStage,
} from "./referrals";
export type {
  ReferralClaim,
  ReferralDecision,
  ReferralRefusal,
  ReferralStage,
} from "./referrals";

export {
  REFERRAL_ASK_DISMISS,
  REFERRAL_ASK_MIN_CUSTOMERS,
  REFERRAL_ASK_MIN_DAYS,
  REFERRAL_ASK_QUIET_DAYS,
  REFERRAL_REWARD_LINE,
  REFERRAL_STAGE_LABELS,
  REFERRAL_SHARE_ACTION,
  REFERRAL_SHARE_COPY,
  REFERRAL_SHARE_TITLE,
  referralAskDecision,
  referralAskHeadline,
  referralShareText,
} from "./referral-share";
export type {
  ReferralAskDecision,
  ReferralAskFacts,
  ReferralAskRefusal,
  SayReferralShare,
} from "./referral-share";

export {
  SIGNUP_SOURCES,
  SIGNUP_SOURCE_LABELS,
  SIGNUP_SOURCE_PROMPT,
  type SignupSourceKey,
} from "./signup-source";
export type { SignupSource } from "./signup-source";

export { CREW_SIZE_BUCKETS } from "./crew-size";
export type { CrewSizeBucket } from "./crew-size";
export {
  SAVED_VIEW_COUNT_CEILING,
  SAVED_VIEW_COUNT_MAX_VIEWS,
  SAVED_VIEW_NAME_MAX,
  SAVED_VIEW_SURFACES,
  SAVED_VIEWS_PER_SURFACE,
  filtersToQuery,
  formatViewCount,
  isEmptyView,
  isSavedViewSurface,
  isValidViewName,
  resolveAssignee,
  sanitizeFilters,
  savedViewFilterKeys,
  viewNamesCollide,
} from "./saved-views";
export type { SavedViewFilters, SavedViewSurface } from "./saved-views";
export {
  BATCH_WINDOW_CHOICES,
  CATEGORY_LABELS,
  DEFAULT_BATCH_WINDOW,
  DEFAULT_DELIVERY,
  DEFAULT_SUMMARY_TIME,
  DELIVERY_COPY,
  DELIVERY_MODES,
  NOTIFICATION_CATEGORIES,
  SUMMARY_TITLE,
  decideDelivery,
  digestLine,
  summaryLine,
} from "./notification-delivery";
export type {
  BatchWindowMinutes,
  DeliveryDecision,
  DeliveryMode,
  NotificationCategory,
} from "./notification-delivery";
export {
  QUIET_HOURS_COPY,
  QUIET_HOURS_DEFAULT,
  isMemberQuietNow,
} from "./member-quiet-hours";
export type { MemberQuietWindow } from "./member-quiet-hours";
export {
  ON_MY_WAY_COPY,
  ON_MY_WAY_PRESETS,
  onMyWayPresetLabel,
  onMyWayText,
  ON_MY_WAY_TEMPLATE,
  type OnMyWayKey,
} from "./on-my-way";
export { isDriving, onTheWay } from "./on-the-way";
export type { OnTheWay } from "./on-the-way";
export type { OnMyWayPreset } from "./on-my-way";
export {
  CONTACT_FIELDS_CAP,
  CONTACT_FIELDS_COPY,
  CONTACT_FIELD_KINDS,
  CONTACT_FIELD_OPTIONS_CAP,
  CONTACT_FIELD_VALUE_MAX,
  contactFieldKey,
  contactFieldValueError,
} from "./contact-fields";
export type { ContactFieldDef, ContactFieldKind } from "./contact-fields";
export {
  ALERT_BANNER_COPY,
  alertTakenLine,
  ON_CALL_COPY,
  ON_CALL_EVENING_START_HOUR,
  ON_CALL_MORNING_END_HOUR,
  ON_CALL_PRESETS,
  nobodyOnCallKey,
  onCallLine,
  onCallRingsKey,
  onCallWindow,
  onCallWindowLine,
} from "./on-call";
export type { OnCallPreset, OnCallWindow } from "./on-call";
export {
  SATISFACTION_ARC_MIN_DELTA,
  SATISFACTION_COPY,
  SATISFACTION_MIN_SAMPLE,
  SATISFACTION_POOR_AT_OR_BELOW,
  formatSatisfaction,
  poorRatingLine,
  satisfactionArcDirection,
  type SatisfactionKey,
  type SaySatisfaction,
} from "./satisfaction";
export {
  JOB_RATED_EVENT,
  RATING_ASK_BODY,
  RATING_ASK_DELAY_HOURS,
  RATING_ASK_HORIZON_HOURS,
  RATING_POOR_AT_OR_BELOW,
  isPoorRating,
  jobRatedLine,
  parseRatingReply,
} from "./job-ratings";
export {
  FEWEST_OFFERED_TIMES,
  MOST_OFFERED_TIMES,
  parsePickedNumber,
  visitOfferTexts,
  type VisitOfferTexts,
} from "./visit-offers";
// D301: the front desk's questions, when it stops, and what an answer fills in.
export {
  FRONT_DESK_CUSTOMERS_A_DAY,
  FRONT_DESK_DEFAULT_QUESTIONS,
  FRONT_DESK_KINDS,
  FRONT_DESK_MAX_QUESTIONS,
  addressFromAnswer,
  frontDeskAsksBack,
  frontDeskDefaultText,
  frontDeskProblem,
  frontDeskQuestions,
  frontDeskStops,
  mentionsStreet,
  nameFromAnswer,
  type FrontDeskKind,
  type FrontDeskProblem,
  type FrontDeskQuestion,
} from "./front-desk";
export {
  AUTOMATIC_TEXT_BOUNDS,
  AUTOMATIC_TEXT_DEFAULTS,
  AUTOMATIC_TEXT_KEYS,
  resolveAutomaticTextSettings,
  type AutomaticTextSettings,
} from "./automatic-text-settings";
export {
  COMPANY_COLUMNS_NOT_SETTINGS,
  COMPANY_SETTING_DEFAULTS,
  NOTIFICATION_COLUMNS_NOT_SETTINGS,
  NOTIFICATION_SETTING_DEFAULTS,
  REVENUE_SETTING_KEYS,
  companySettingDefault,
  type CompanySettingKey,
  type SettingDefault,
  type SettingValue,
} from "./setting-defaults";
export {
  APPOINTMENT_CONFIRMED_EVENT,
  APPOINTMENT_CONFIRMED_LINE,
  APPOINTMENT_CONFIRM_KEYWORDS,
  CONFIRM_KEYWORDS_ALSO_CARRIER,
  DEFAULT_REMINDER_RULES,
  REMINDER_OFFSET_MAX_MINUTES,
  REMINDER_OFFSET_MIN_MINUTES,
  REMINDER_RULES_CAP,
  isAppointmentConfirmation,
  reminderOffsetLabel,
  type ReminderCopyKey,
  type SayReminder,
} from "./appointment-reminders";
export { trimTrailingCharacters } from "./trim-trailing-characters";
export { firstOf, mendJson, parseWhole, wholeText } from "./whole-text";
export { mergeText } from "./merge-text";
export {
  SCHEDULED_BODY_MAX,
  SCHEDULED_HOLD_REASONS,
  SCHEDULED_HOLD_REASON_KEYS,
  scheduledHoldText,
  SCHEDULED_HORIZON_DAYS,
  SCHEDULED_MESSAGE_STATUSES,
  SCHEDULED_PER_COMPANY_CAP,
  SCHEDULED_PER_THREAD_CAP,
  SCHEDULED_PRESET_HOUR,
  SCHEDULED_SEND_COPY,
  isScheduledMessageLive,
  nextMorning,
  schedulePresets,
  type SchedulePresetKey,
  scheduledClockProvenance,
  type ScheduledClockKey,
  scheduledReasonRecovers,
} from "./scheduled-send";
export { OUTBOUND_HOLD_COPY } from "./scheduled-hold-copy";
export type {
  ScheduledHoldReason,
  ScheduledHoldReasonKey,
  ScheduledMessageStatus,
  ScheduledSendCopyKey,
  SchedulePreset,
} from "./scheduled-send";
export {
  QUOTE_OPTIONS_MAX,
  QUOTE_OPTION_NAME_MAX,
  QUOTE_STATUSES,
  chosenQuoteWork,
  highestQuotePrice,
  lowestQuotePrice,
  canRemindAboutQuote,
  QUOTE_EXPIRY_DAYS,
  QUOTE_REMINDER_DAYS,
  QUOTE_REMINDER_GAP_MS,
  nextQuoteReminderAt,
  quoteReminderSms,
  quoteSms,
  QUOTE_STATUS_KEYS,
  canTransitionQuote,
  effectiveQuoteStatus,
  isQuoteDecided,
  isQuoteDecidedForWinRate,
  isQuoteOutstanding,
  isQuoteStatus,
  type QuoteOption,
  type QuoteState,
  type QuoteStatus,
  type QuoteStatusKey,
} from "./quotes";

export {
  PIPELINE_SEED_NAMES,
  PIPELINE_STAGES,
  isPipelineStage,
  pipelineDeleteWarning,
  pipelineInsight,
  pipelineInsightKeys,
  pipelineWinRate,
} from "./pipeline";
export type {
  PipelineInsightKey,
  PipelineInsightMessage,
  PipelineReport,
  PipelineStage,
} from "./pipeline";
export {
  WHATS_NEW,
  hasUnseenWhatsNew,
  latestWhatsNewDate,
} from "./whats-new";
export type { WhatsNewEntry } from "./whats-new";
export { WHATS_NEW_ENTRIES } from "./whats-new-entries";
export {
  RELEASE_SUBJECT,
  judgeWhatsNew,
  type ReleaseWindow,
  type WhatsNewVerdict,
} from "./whats-new-rule";
export {
  TAG_SUGGEST_DISTANCE,
  TAGS_PER_WORKSPACE,
  editDistance,
  normalizeTagName,
  suggestExistingTag,
  tagNameDistance,
} from "./tag-similarity";
export type { TagLike, TagSuggestion } from "./tag-similarity";
export { conversationLead, LINES_IN_SIGHT, linesOf, QUIET_LEADS, WORK_UNDER_WAY_MINUTES } from "./conversation-lead";
export type { Lead, LeadFacts, LeadKind } from "./conversation-lead";
export { resentTexts, type SentText } from "./resent-texts";
export {
  ATTRIBUTION_PARAMS,
  ATTRIBUTION_PATH_MAX,
  ATTRIBUTION_VALUE_MAX,
  attributionParams,
  isMeaningfulTouch,
  referrerHost,
  sanitizeAttributionValue,
  sanitizeLandingPath,
} from "./attribution";
export type { AttributionParam, FirstTouch } from "./attribution";

// #328 — the currency a workspace is billed in, and the price book behind it.
export {
  ASSUMED_USD_PER_CAD,
  BILLING_CURRENCIES,
  billingCurrencyOf,
  currencyForCountry,
  DEFAULT_BILLING_CURRENCY,
  formatMoney,
  isBillingCurrency,
  MAX_FX_ABSORPTION,
  OVERAGE_CENTS_PER_SEGMENT,
  PLAN_PRICE_CENTS,
  planRevenueUsdCents,
  US_REGISTRATION_FEE_CENTS,
  usdCentsOf,
  VOICE_OVERAGE_CENTS_PER_MINUTE,
  type BillingCurrency,
} from "./billing-currency";

/**
 * #303 — signup screening for the categories `/legal/aup` §4 prohibits.
 * Returns suspicion, never a verdict: a business name is weak evidence and a
 * person decides.
 */
export {
  screenBusinessName,
  screeningSummary,
  type CategoryMatch,
  type ProhibitedCategory,
} from "./prohibited-categories";

/**
 * #286 — the sentence a member sees where a number they cannot access would
 * have been. One place, so all three clients say the same thing.
 */
export {
  hiddenNumbersNotice,
  type HiddenNumbersKey,
  type SayHiddenNumbers,
} from "./hidden-numbers-notice";

/**
 * #224 / D133 — text-to-pay. The six-state answer the thread shows, the amount
 * bounds all four surfaces enforce, and the text the customer receives, which
 * the API composes from here so a composer preview is the real message.
 */
export {
  PAYMENT_DESCRIPTION_MAX,
  PAYMENT_MAX_CENTS,
  PAYMENT_MIN_CENTS,
  parseMoneyInputToCents,
  paymentAmountProblem,
  canRemindAboutPayment,
  isMoneyOwed,
  PAID_BY,
  PAID_BY_HAND,
  PAYMENT_REMINDER_GAP_MS,
  paymentRequestCancellable,
  paymentRequestLabel,
  paymentRequestState,
  payoutReadiness,
  payoutReadinessCopy,
  payoutReadinessKeys,
  type PayoutReadinessKey,
  payoutRequirementCopy,
  type PayoutRequirementCopy,
  type PayoutRequirementKey,
  type PaymentAmountProblem,
  type PaidBy,
  type PaidByHand,
  type PaymentRequestFacts,
  type PaymentRequestState,
  type PaymentRequestStatus,
  type PaymentStateKey,
  type PayoutAccountFacts,
  type PayoutReadiness,
} from "./payments";
/**
 * The two sentences that need the money formatter, kept in their own module so
 * the RULES above stay importable by the parity-vector generator.
 */
export {
  paymentAmountProblemCopy,
  paymentReminderSms,
  paidOn,
  paymentReceiptSms,
  paymentRequestSms,
  type PaymentAmountKey,
  type SayPaymentAmount,
} from "./payments-copy";

/**
 * #307 — per-number identity. One implementation of "the number's value if it
 * has one, else the workspace's", because a rule this small written five
 * times is how a caller meets two different names in one interaction.
 */
export {
  inheritedFields,
  resolveNumberIdentity,
  // #278: what a call does outside hours, resolved by the same one rule.
  AFTER_HOURS_CALLS,
  isAfterHoursCalls,
  type AfterHoursCalls,
  // #278: how the phones ring, and for how long.
  RING_SECONDS_MAX,
  RING_SECONDS_MIN,
  RING_STEP_SECS,
  type RingMeReason,
  RING_STRATEGIES,
  clampRingSeconds,
  isRingStrategy,
  type RingStrategy,
  type CompanyIdentity,
  type NumberIdentity,
  type NumberOverrides,
  type Resolved,
} from "./number-identity";

export { normalizeDeviceLocale } from "./device-locale";
export {
  LOCALES,
  resolveUiLocale,
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  EN_COPY,
  FR_CA_COPY,
  isLocale,
  resolveLocale,
  copyFor,
  copyForContact,
  type Locale,
  type AutomatedCopy,
} from "./locale";

export {
  PORT_DATED_ADVICE,
  PORT_DATED_STATUSES,
  isPortDated,
  carrierAsksByText,
  needsTransferPin,
} from "./porting";


// D262: what needs the member, as one list, on the website and both phones.
export { firstNeeds, type Need, type NeedKind, needsInOrder, NEEDS_SHOWN } from "./needs-you";

// #540: which panels a member has put away, and the line between a preference
// and missing a customer — the queue is not in the hideable set.
export {
  DASHBOARD_PANEL_IDS,
  DASHBOARD_PANEL_LABELS,
  DASHBOARD_PANELS_DEFAULT,
  type DashboardPanelId,
  isPanelVisible,
  normaliseHiddenPanels,
} from "./dashboard-panels";

// #736: the For you page as panels a member arranges, packed without holes.
export {
  type DashboardLayout,
  DEFAULT_DASHBOARD_LAYOUT,
  LAYOUT_PANEL_IDS,
  type LayoutEntry,
  type LayoutPanelId,
  movePanelTo,
  normaliseDashboardLayout,
  PANEL_SIZES,
  PANEL_SPAN,
  type PanelBox,
  type PanelPlacement,
  type PanelSize,
  placePanels,
  removePanel,
  showPanel,
  STORED_PANEL_IDS,
} from "./dashboard-layout";

// #539: one instant, two wall clocks — say both, but only when they differ.
// The rule and the words live here; formatting stays with each client's own
// date formatter.
export {
  bothClocks,
  CLOCK_CHOICE_DEFAULT,
  CLOCK_CHOICE_LABELS,
  CLOCK_HERE,
  CLOCK_THERE,
  type ClockChoice,
  instantForWallClock,
  sameClock,
  type WallClock,
  wallClockInZone,
} from "./two-clocks";

// #538: taking powers away from yourself, said out loud first. An admin who
// demotes themselves loses the capability that would let them change it back.
export {
  CAPABILITY_PLAIN_NAMES,
  capabilitiesLost,
  isDowngrade,
  losesRoleControl,
  SELF_DOWNGRADE_ACK,
  SELF_DOWNGRADE_REQUIRED_MESSAGE_KEY,
  selfDowngradeWarning,
  type SaySelfDowngrade,
  type SelfDowngradeKey,
} from "./self-downgrade";

// #538 (audit): going quiet while you are the one on call. The pages still fire
// and reach nothing, and nobody else is told.
export {
  isOnCallNow,
  ON_CALL_SILENCE_CANCEL,
  ON_CALL_SILENCE_CONFIRM,
  onCallSilenceWarning,
  type OnCallSilenceKey,
  type SayOnCallSilence,
} from "./on-call-notifications";

// #537: the words in front of a handover. Three mechanisms, one dialog — sending
// somebody to open an app they never installed is a dead end, so the copy differs.
//
// #581/#7: but NOT only the copy. `HANDOVER_CODE_DESTINATION` is the part that is not
// wording at all — who checks the six digits — and it has to be exported alongside the
// sentences, because a client that can read the words but not the destination is
// exactly the client that posts the digits at the wrong end. Two of these kinds share
// their sentence word for word and do not share a destination.
// #582 — the two letters in an avatar, decided ONCE. They were computed five
// separate times and the five disagreed, two of them on the same screen.
export { avatarInitials } from "./avatar-initials";
// #583/D131: the two sentences that promise a customer their money back. Ported
// to Kotlin and Swift and held to the TypeScript by generated parity vectors,
// because a promise typed out three times is a promise that drifts.
export {
  prepaidConversionCopy,
  type PrepaidConversionCopy,
  type PrepaidConversionKey,
  type PrepaidPlan,
  type SayPrepaidConversion,
} from "./prepaid-conversion-copy";

export {
  HANDOVER_CODE_DESTINATION,
  HANDOVER_CONFIRM_FIELD,
  HANDOVER_CONFIRM_REJECTED,
  HANDOVER_CONFIRM_RESEND,
  HANDOVER_CONFIRM_RESENT,
  HANDOVER_RESENT_SECONDS,
  HANDOVER_CONFIRM_SUBMIT,
  HANDOVER_CONFIRM_SUBMITTING,
  HANDOVER_CONFIRM_TITLE,
  HANDOVER_CONFIRM_WHERE,
  type HandoverCodeDestination,
  handoverConfirmationKind,
  type HandoverConfirmationKind,
  isHandoverCode,
} from "./handover-confirmation";

// #595 — the bookkeeper's usage export, on all three clients. The default period
// and the words live here rather than in whichever client built the surface first.
export {
  EXPORT_USAGE_ACTION,
  EXPORT_USAGE_NOTE,
  lastCompleteMonth,
  USAGE_EXPORT_CAPABILITY,
  type UsageExportKey,
} from "./usage-export";

// #330 — handing the truck phone to whoever is covering the evening. A full, clean
// exit made fast, rather than a stored account switcher: keeping the previous
// person's session on the device is the thing that issue exists to stop.
export {
  HAND_OVER_PHONE_ACTION,
  HAND_OVER_PHONE_CANCEL,
  HAND_OVER_PHONE_CONFIRM,
  HAND_OVER_PHONE_TITLE,
  handOverPhoneBody,
  handOverPhoneCosts,
} from "./hand-over-phone";

// #294 — before and after, carried by the NOTE rather than by the file, so D28's
// two doors stay the only ways in. Grouping, ordering and attribution all fall out
// of the same column.
export {
  WORK_PHASES,
  WORK_PHASE_LABELS,
  WORK_PHASE_UNSET_LABEL,
  groupJobPhotos,
  isWorkPhase,
  jobPhaseSummary,
  jobPhotosSms,
  type JobPhotoGroup,
  type JobPhotoLike,
  type WorkPhase,
  type WorkPhaseKey,
} from "./work-phase";

// #294 — an arrow and a circle, burned into the photo on the client so what reaches
// the server is an ordinary note attachment. The arithmetic is shared because three
// clients draw the same marks.
export {
  MARKUP_HALO,
  MARKUP_HALO_SCALE,
  MARKUP_HINT,
  MARKUP_HINT_SECOND_TAP,
  MARKUP_INK,
  MARKUP_SAVE,
  MARKUP_TOOLS,
  MARKUP_TOOL_LABELS,
  MARKUP_UNDO,
  arrowHead,
  circleFromDrag,
  isDeliberateDrag,
  markedUpFileName,
  markupStrokeWidth,
  type MarkupPoint,
  type MarkupTool,
  type MarkupKey,
} from "./photo-markup";

// #473 — which second factors somebody holds, and what to call them. One rule,
// three clients: web renders it, and Android and iOS hold hand-ports guarded
// against this list.
export {
  MFA_SUMMARY_KEYS,
  NAMED_MFA_FACTOR_TYPES,
  hasAuthenticatorFactor,
  hasPasskeyFactor,
  mfaSummaryKey,
  missingMfaFactorTypes,
  type MfaSummaryKey,
  type NamedMfaFactorType,
} from "./mfa-factors";

export {
  parseQuickAdd,
  zonedToInstant,
  type QuickAddContext,
  type QuickAddLabel,
  type QuickAddMember,
  type QuickAddPriority,
  type QuickAddResult,
  type QuickAddUnderstood,
} from "./quick-add";
export { taskNameFromText, textSaysMore } from "./task-name";

export {
  parseReferenceTokens,
  recordReferenceText,
  referenceQueryAt,
  taskNumberLabel,
  taskReferenceText,
  type ReferenceKind,
  type ReferenceToken,
} from "./task-references";

// #721 — whether the carrier flagged a caller. One rule for routing and for
// every call log, ported to Kotlin and Swift against vectors/call-screening.json.
export { callLooksSpam } from "./call-screening";

// #721 — where an inbound call went and why, stored on calls.routing.
export { CALL_ROUTINGS, isCallRouting, type CallRouting } from "./call-routing";
// #725 — why a call ended, stored on calls.ended_reason.
export {
  CALL_END_REASONS,
  isCallEndReason,
  type CallEndReason,
} from "./call-end-reasons";
// #725 — the steps of one call, on that call's own timeline.
export { CALL_STEP_KINDS, isCallStepKind, type CallStepKind } from "./call-steps";
// #725 — which automation sent a text, stored on messages.automation.
export {
  MESSAGE_AUTOMATIONS,
  isMessageAutomation,
  type MessageAutomation,
} from "./message-automations";

// #713: one tag control across a selection: every item, some, or none.
export {
  tagSelectionState,
  tagToggleAction,
  type TagSelectionState,
} from "./tag-selection";

// #720: which words a date is shown in ("now", "12m", "3:42 PM", "Sat"…),
// ported to Kotlin and Swift against vectors/timestamp-shape.json.
export {
  timestampShape,
  type TimestampBucket,
  type TimestampShape,
} from "./timestamp-shape";

// #722 phase 1: every lifecycle as data (states, edges, entry-only effects,
// allowed actions per role). Namespaced so its helper names cannot collide.
export * as stateMachines from "./state-machines/index";

export { formatPhone } from "./phone-format";
export { FORMER_SUBPROCESSORS, SUBPROCESSORS } from "./subprocessors";
export { foldTapbacks, parseTapback, type Tapback } from "./tapback";
export { registrationPhone, registrationPostalCode, registrationTaxId } from "./registration-details";
export { TEXT_CODE_SIZE, textCode, textCodeLink } from "./text-code";
