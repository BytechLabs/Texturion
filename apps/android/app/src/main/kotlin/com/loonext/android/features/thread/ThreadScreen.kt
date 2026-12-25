package com.loonext.android.features.thread

import com.loonext.android.features.compose.BannerAction
import com.loonext.android.features.compose.BannerFix
import com.loonext.android.features.compose.ComposerBanner
import com.loonext.android.features.compose.bannerFix
import com.loonext.android.features.compose.nextCap
import com.loonext.android.features.compose.offersCallInstead
import com.loonext.android.features.settings.BillingCurrency
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.loonext.android.features.tasks.Planner
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.features.settings.describeCapChange
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.showUndo
import android.Manifest
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.features.settings.TrashSource
import com.loonext.android.features.settings.TrashSourceDialog
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Sell
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.CheckBoxOutlineBlank
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.NotificationAdd
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.Report
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.diag.RecentErrors
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.ConversationAllowed
import com.loonext.android.core.model.ConversationStatus
import com.loonext.android.core.model.allows
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.compose.OnMyWay
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.model.customerStillHasCopy
import com.loonext.android.core.model.shouldOfferThreadSummaryFor
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.core.model.isConversationFlaggedUrgent
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.features.attachments.openOriginal
import com.loonext.android.features.compose.bannerKind
import com.loonext.android.features.contacts.contactRepeatBadge
import com.loonext.android.features.settings.openExternal
import com.loonext.android.ui.common.LocalOpenTrash
import com.loonext.android.features.settings.supportMailto
import com.loonext.android.features.tasks.ReferenceSource
import com.loonext.android.features.tasks.ReferenceTarget
import com.loonext.android.features.tasks.rememberReferenceSource
import com.loonext.android.features.settings.supportSituation
import com.loonext.android.features.settings.supportSubjectFor
import com.loonext.android.features.tasks.CallTaskButton
import com.loonext.android.features.tasks.NewTaskCustomer
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.NewTaskStart
import com.loonext.android.features.tasks.answeredCallSessionOf
import com.loonext.android.features.tasks.newTaskFromText
import com.loonext.android.features.tasks.taskWhen
import com.loonext.android.core.realtime.PRESENCE_HEARTBEAT_MS
import com.loonext.android.core.realtime.RealtimeState
import com.loonext.android.core.realtime.TYPING_THROTTLE_MS
import com.loonext.android.core.realtime.TYPING_TTL_MS
import com.loonext.android.core.realtime.presenceEntries
import com.loonext.android.core.realtime.presenceLabel
import com.loonext.android.core.realtime.viewersOf
import com.loonext.android.core.snooze.SnoozeLead
import com.loonext.android.core.snooze.isSnoozed
import com.loonext.android.core.snooze.snoozeReturnLabel
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerMode
import com.loonext.android.features.compose.IncomingShare
import com.loonext.android.features.compose.stageIncomingShare
import com.loonext.android.features.compose.DraftSuggestionsCache
import com.loonext.android.features.compose.Nanp
import com.loonext.android.features.compose.MAX_NOTE_FILES
import com.loonext.android.features.compose.NoteFileUploader
import com.loonext.android.features.compose.ThreadComposer
import com.loonext.android.features.compose.WrapUpTranscriber
import com.loonext.android.features.compose.rememberAttachmentPicker
import com.loonext.android.features.compose.rememberComposerState
import com.loonext.android.features.compose.selectComposerBanner
import com.loonext.android.features.compose.stageNoteFiles
import com.loonext.android.features.compose.usSendApproved
import com.loonext.android.features.compose.usSuspended
import com.loonext.android.features.compose.usTextingOff
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ConversationActionId
import com.loonext.android.ui.common.ConversationActionsInput
import com.loonext.android.ui.common.ConversationSurface
import com.loonext.android.ui.common.OptOutState
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.common.conversationActions
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LouIcon
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.UrgentBadge
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.initialsOf
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.Haptics
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role

/**
 * One conversation: header (identity → contact panel, Call button, status,
 * assignee, overflow) → interleaved timeline (newest-first,
 * reverseLayout) → composer or gate banner. State-based detail screen —
 * callers own the "which conversation is open" state.
 *
 * [onOpenConversation] navigates to ANOTHER conversation (the contact panel's
 * prior-conversations rows); callers that own the open-thread state wire it
 * as `{ openConversationId = it }`. Rows stay un-tappable until wired.
 */
@Composable
fun ThreadScreen(
    graph: AppGraph,
    companyId: String,
    me: Me,
    conversationId: String,
    onBack: () -> Unit,
    onDialPhone: (String) -> Unit,
    onTextPhone: (String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenConversation: ((conversationId: String) -> Unit)? = null,
    /** #217: open a message/checklist task's detail (MainActivity Overlay.Task). */
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** Search-result jump: scroll to this message and flash it briefly. */
    highlightMessageId: String? = null,
    /** Open a settings page: what the business does, under the drafts, or the fix for a blocked text. */
    onOpenSettings: (SettingsSection) -> Unit = {},
    /** #465: open the full contact screen from the conversation panel. */
    onOpenContact: ((contactId: String) -> Unit)? = null,
    findQuery: String? = null,
    incomingShare: IncomingShare? = null,
    onShareConsumed: () -> Unit = {},
) {
    val context = LocalContext.current
    val openTrash = LocalOpenTrash.current
    // #289: this phone's own answer about its own data plan. Device-scoped,
    // not workspace-scoped — the same person on a laptop has a different one.
    val wifiOnlyOriginals by graph.prefs.wifiOnlyOriginals
        .collectAsStateWithLifecycle(initialValue = false)
    val scope = rememberCoroutineScope()
    // #228: the reader's language, handed to the two things that build a
    // sentence outside composition — the uploader's own refusals, and the
    // controller's snackbars.
    val readerLocale = LocalAppLocale.current
    val repo = remember(graph) { MessagingRepository(graph.api) }
    // #690: chips in internal notes and the `#` picker in the note box. A tap
    // opens the task, customer or conversation the chip names.
    val references = rememberReferenceSource(graph, companyId) { target ->
        when (target) {
            is ReferenceTarget.Task -> onOpenTask?.invoke(target.id)
            is ReferenceTarget.Contact -> onOpenContact?.invoke(target.id)
            is ReferenceTarget.Conversation -> onOpenConversation?.invoke(target.id)
        }
    }
    val uploader = remember(graph, readerLocale) {
        NoteFileUploader(graph.api, BuildConfig.API_URL, readerLocale)
    }
    val controller = remember(companyId, conversationId) {
        ThreadController(
            repo = repo,
            meRepo = graph.meRepo,
            uploader = uploader,
            appContext = context.applicationContext,
            cache = graph.storeCache,
            companyId = companyId,
            conversationId = conversationId,
            meUserId = me.user_id,
            scope = graph.appScope,
            outboxCoordinator = graph.outbox,
        )
    }
    // Kept current rather than passed once: the controller outlives a language
    // change made in Settings while this thread is open.
    SideEffect {
        controller.locale = readerLocale
    }

    BackHandler(onBack = onBack)
    LaunchedEffect(controller) { controller.start() }
    LaunchedEffect(controller) {
        graph.realtime.events.collect { controller.onRealtime(it) }
    }
    LaunchedEffect(controller) {
        graph.realtime.reconnected.collect { controller.refreshAfterReconnect() }
    }
    LaunchedEffect(controller) {
        graph.outbox.rows.collect { controller.updateQueuedRows(it) }
    }
    LaunchedEffect(controller) {
        graph.outbox.deliveries.collect { controller.onOutboxDelivered(it) }
    }
    // #215: a frame missed while this thread was backgrounded/blurred is lost
    // until a re-JOIN — self-heal on return to the foreground via the same
    // refetch the reconnect path uses.
    ResyncOnResume(controller) {
        controller.refreshAfterReconnect()
    }
    // Mark read on open and again whenever the newest message id changes.
    LaunchedEffect(controller, controller.newestMessageId) { controller.markRead() }

    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(controller.notice) {
        val notice = controller.notice ?: return@LaunchedEffect
        val actionLabel = notice.actionLabel
        val trashLabel = notice.trashLabel
        if (actionLabel != null) {
            snackbar.showUndo(notice.text, actionLabel, trashLabel) { notice.action?.invoke() }
        } else {
            snackbar.showSnackbar(notice.text)
        }
    }

    // "Photos & files" replaces the thread in place (state-based navigation,
    // like the thread itself) — back returns to the conversation.
    var galleryOpen by remember(conversationId) { mutableStateOf(false) }

    Box(modifier.fillMaxSize()) {
        when (val load = controller.load) {
            // First-fetch shimmer in the thread's own bubble grammar
            // (cache-first #176 makes this a once-per-conversation sight).
            is LoadState.Loading -> ThreadSkeleton()
            is LoadState.Failed -> {
                if (load.code == ApiErrorCode.NOT_FOUND) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                    ) {
                        Text(
                            t("thread.notFound"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        SecondaryButton(onClick = onBack) { Text(t("thread.backToInbox")) }
                    }
                } else {
                    LoadError(load.message, onRetry = { controller.retryInitialLoad() })
                }
            }

            is LoadState.Ready ->
                if (controller.conversationDeleted) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                    ) {
                        Text(
                            t("thread.conversationDeleted"),
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            t("thread.conversationDeletedHint"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 6.dp, bottom = 10.dp),
                        )
                        SecondaryButton(onClick = { controller.restoreConversation() }) {
                            Text(t("thread.undo"))
                        }
                        SecondaryButton(onClick = openTrash) {
                            Text(t("trash.viewTrash"))
                        }
                        SecondaryButton(onClick = onBack) { Text(t("thread.backToInbox")) }
                    }
                } else if (galleryOpen) {
                    AttachmentsGalleryScreen(
                        repo = repo,
                        cache = graph.storeCache,
                        companyId = companyId,
                        conversationId = conversationId,
                        contactName = controller.conversation?.let { detail ->
                            detail.contact.name ?: formatPhone(detail.contact.phone_e164)
                        }.orEmpty(),
                        onBack = { galleryOpen = false },
                        onNotice = { scope.launch { snackbar.showSnackbar(it) } },
                    )
                } else {
                    ThreadLoaded(
                        graph = graph,
                        references = references,
                        controller = controller,
                        repo = repo,
                        companyId = companyId,
                        me = me,
                        highlightMessageId = highlightMessageId,
                        findQuery = findQuery,
                        incomingShare = incomingShare,
                        onShareConsumed = onShareConsumed,
                        onOpenSettings = onOpenSettings,
                        onOpenContact = onOpenContact,
                        onDialPhone = onDialPhone,
                        onTextPhone = onTextPhone,
                        onBack = onBack,
                        // #189 file chips: mint a signed URL, open.
                        onOpenAttachment = { attachment ->
                            scope.launch {
                                try {
                                    // #240: handing the file to another app
                                    // means handing over the FILE, not a
                                    // picture of it.
                                    //
                                    // #289: which is exactly why it waits for
                                    // Wi-Fi when somebody has asked it to. The
                                    // thread above already rendered from a
                                    // 200 KB preview; this is the 25 MB one.
                                    openOriginal(
                                        context = context,
                                        wifiOnlyOriginals = wifiOnlyOriginals,
                                        snackbar = snackbar,
                                        locale = readerLocale,
                                        mint = {
                                            repo.attachmentUrl(
                                                companyId,
                                                attachment.id,
                                                "original",
                                            ).url
                                        },
                                    )
                                } catch (cause: Exception) {
                                    snackbar.showSnackbar(cause.userMessage(readerLocale))
                                }
                            }
                        },
                        onNotice = { scope.launch { snackbar.showSnackbar(it) } },
                        onOpenGallery = { galleryOpen = true },
                        onOpenConversation = onOpenConversation,
                        onOpenTask = onOpenTask,
                    )
                }
        }
        // Keyboard: the #187/#199 route host pads the ime; a local imePadding
        // here was a consumed no-op and is gone (ImeContractLintTest).
        AppSnackbarHost(
            snackbar,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
    }
}

@Composable
internal fun ThreadActionCards(content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier
            .heightIn(max = 192.dp)
            .verticalScroll(rememberScrollState()),
        content = content,
    )
}

@Composable
private fun ThreadLoaded(
    graph: AppGraph,
    references: ReferenceSource,
    controller: ThreadController,
    repo: MessagingRepository,
    companyId: String,
    me: Me,
    onBack: () -> Unit,
    onDialPhone: (String) -> Unit,
    onTextPhone: (String) -> Unit,
    onOpenAttachment: (AttachmentSummary) -> Unit,
    onNotice: (String) -> Unit,
    onOpenGallery: () -> Unit,
    onOpenConversation: ((conversationId: String) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenSettings: (SettingsSection) -> Unit,
    onOpenContact: ((contactId: String) -> Unit)?,
    highlightMessageId: String? = null,
    findQuery: String? = null,
    incomingShare: IncomingShare? = null,
    onShareConsumed: () -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val detail = controller.conversation ?: return
    val canLinkPhones = controller.canLinkMessagePhones && !detail.is_spam && detail.spam_suspected_at == null
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    val viewerReadOnly = role == MemberRole.READ_ONLY
    val canContactPhone = detail.viewer_level == "text" && !viewerReadOnly
    var messagePhone by remember { mutableStateOf<String?>(null) }
    val selectMessagePhone: (String) -> Unit = remember { { messagePhone = it } }

    LaunchedEffect(canLinkPhones) {
        if (!canLinkPhones) messagePhone = null
    }
    // Read in composition; the callbacks and `remember` blocks below run
    // outside it, where a @Composable lookup cannot go.
    val locale = LocalAppLocale.current
    val micRefusedCopy = t("thread.micNeededForCalls")
    val copiedCopy = t("thread.copied")
    val teammateName = t("thread.teammate")
    val names = remember(controller.members, teammateName) {
        memberNames(controller.members, teammateName)
    }
    val contactName = detail.contact.name ?: formatPhone(detail.contact.phone_e164)
    val drafts = remember { ComposerDrafts(context.applicationContext) }
    val composer = rememberComposerState(controller.conversationId, drafts)
    LaunchedEffect(incomingShare, composer.draftLoaded, canContactPhone) {
        if (incomingShare != null && composer.draftLoaded) {
            if (canContactPhone) stageIncomingShare(context, composer, incomingShare, locale, onNotice)
            onShareConsumed()
        }
    }
    val allowFailureActions = canContactPhone && controller.threadOptedOut != true
    val finishDraftCopy = t("thread.finishCurrentDraft")

    // #507: the wrap-up a crew member speaks into their own phone after a call
    // has ended. Multipart, so it goes through its own small client for the
    // same reason NoteFileUploader above does — ApiClient speaks JSON bodies.
    val wrapUpTranscriber = remember(graph, locale) {
        WrapUpTranscriber(graph.api, BuildConfig.API_URL, locale)
    }

    // #234: deleting a queued message throws away words the person wrote and
    // that nothing else holds — the draft is long gone by then. Confirming is
    // the one place in this screen where a step is worth the friction.
    // *Applying: Ethical Friction — a deliberate pause before the irreversible.*
    var confirmDiscardQueued by remember(controller) { mutableStateOf<PendingSend?>(null) }

    val softphone = remember(graph) { SoftphoneManager.get(context, graph.api) }
    var placingCall by remember(controller) { mutableStateOf(false) }
    fun placeCall() {
        if (placingCall || controller.threadOptedOut == true) return
        placingCall = true
        // Idempotent registration — the thread may be the first calls surface
        // this process touches.
        softphone.start(companyId, me.display_name)
        scope.launch {
            try {
                softphone.placeCall(
                    displayName = contactName,
                    conversationId = controller.conversationId,
                )
            } catch (cause: Exception) {
                onNotice(cause.userMessage(locale))
            } finally {
                placingCall = false
            }
        }
    }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            placeCall()
        } else {
            onNotice(micRefusedCopy)
        }
    }

    var contactPanelOpen by remember(controller) { mutableStateOf(false) }
    var tagSheetOpen by remember(controller) { mutableStateOf(false) }

    val listState = rememberLazyListState()
    val zone = remember { ZoneId.systemDefault() }
    val (visibleMessages, reactions) = remember(controller.messages) { foldTapbacks(controller.messages) }
    val timeline = remember(
        controller.messages,
        controller.events,
        controller.pendingSends,
        controller.filter,
        controller.allMessagesLoaded,
        controller.awayFromNewest,
        locale,
    ) {
        buildTimeline(
            messages = visibleMessages,
            events = controller.events,
            pending = controller.pendingSends,
            filter = controller.filter,
            allMessagesLoaded = controller.allMessagesLoaded,
            zone = zone,
            today = LocalDate.now(zone),
            locale = locale,
            awayFromNewest = controller.awayFromNewest,
        )
    }

    // Scroll-back pagination: reverseLayout means the LAST index is the oldest.
    LaunchedEffect(listState, controller) {
        snapshotFlow {
            val info = listState.layoutInfo
            (info.visibleItemsInfo.lastOrNull()?.index ?: 0) to info.totalItemsCount
        }
            .distinctUntilChanged()
            .collect { (lastVisible, total) ->
                if (total > 0 && lastVisible >= total - 5) controller.loadOlderMessages()
            }
    }

    // #718: an anchored window also pages the other way. The first index is the
    // newest row, so nearing it means nearing the end of what is loaded.
    LaunchedEffect(listState, controller) {
        snapshotFlow { listState.firstVisibleItemIndex }
            .distinctUntilChanged()
            .collect { first ->
                if (first <= 4 && controller.awayFromNewest) controller.loadNewerMessages()
            }
    }

    var showNewPill by remember { mutableStateOf(false) }

    // An announcement event, not a live region: a one-pixel live-region node never
    // spoke under TalkBack, with the sentence already set on it.
    val announceView = LocalView.current
    var heardMessages by remember(controller) { mutableStateOf<List<Message>?>(null) }
    val incomingCopy = t("thread.announceIncoming", "body" to "{body}")
    val failedCopy = t("thread.announceFailed")
    LaunchedEffect(controller.messages) {
        val said = threadAnnouncement(heardMessages, controller.messages)
        heardMessages = controller.messages
        val sentence = when (said) {
            is ThreadAnnouncement.Incoming -> incomingCopy.replace("{body}", said.body)
            ThreadAnnouncement.Failed -> failedCopy
            null -> return@LaunchedEffect
        }
        @Suppress("DEPRECATION")
        announceView.announceForAccessibility(sentence)
    }

    // Your OWN sends always jump to the bottom — you want to see what you
    // just sent regardless of where you'd scrolled.
    LaunchedEffect(controller.pendingSends.size) {
        if (controller.pendingSends.isNotEmpty()) {
            controller.jumpToLatest()
            listState.animateScrollToItem(0)
        }
    }

    // Any OTHER new row (teammate message, note, task line): stick to bottom
    // when already there, otherwise surface the "New message" pill instead of
    // silently growing the list below the fold (founder: needs a subtle
    // scroll-to-bottom action when something arrives while scrolled up).
    LaunchedEffect(controller.newestMessageId) {
        if (controller.newestMessageId == null) return@LaunchedEffect
        // Paging down an anchored window changes the first row too.
        if (controller.awayFromNewest) return@LaunchedEffect
        if (listState.firstVisibleItemIndex <= 1) {
            listState.scrollToItem(0)
        } else {
            showNewPill = true
        }
    }

    // "New message ↓" pill when an inbound lands while scrolled up.
    LaunchedEffect(controller.newInboundTick) {
        if (controller.newInboundTick == 0) return@LaunchedEffect
        if (controller.awayFromNewest) return@LaunchedEffect
        if (listState.firstVisibleItemIndex > 2) showNewPill = true
        else listState.animateScrollToItem(0)
    }
    LaunchedEffect(listState) {
        snapshotFlow { listState.firstVisibleItemIndex }.collect {
            if (it <= 1) showNewPill = false
        }
    }

    // Pinned-banner jump target: scroll once the message is in the timeline.
    var jumpToMessageId by remember { mutableStateOf<String?>(null) }

    // #217 go-to-message: the highlight target (a task's source message, or a
    // search hit) may sit deeper than the loaded window. Page back until it
    // lands — keyed on the target ALONE so timeline growth never cancels the
    // walk mid-page. The flash+jump effect below fires once it's present.
    LaunchedEffect(highlightMessageId) {
        val target = highlightMessageId ?: return@LaunchedEffect
        // The first load replaces the list; the window must land after it.
        snapshotFlow { controller.load is LoadState.Ready }.first { it }
        if (controller.messages.none { it.id == target }) {
            controller.ensureMessageLoaded(target)
        }
    }

    // The row to FLASH (search-result indication). Set when the highlight
    // target lands in the timeline; cleared after the flash animation.
    var flashMessageId by remember { mutableStateOf<String?>(null) }
    var findOpen by remember(controller) { mutableStateOf(!findQuery.isNullOrBlank()) }
    var findTarget by remember(controller) { mutableStateOf<String?>(null) }
    LaunchedEffect(findTarget) {
        val target = findTarget ?: return@LaunchedEffect
        if (controller.ensureMessageLoaded(target)) {
            controller.filter = ThreadFilter()
            jumpToMessageId = target
            flashMessageId = target
        }
        findTarget = null
    }
    LaunchedEffect(highlightMessageId, timeline.size) {
        val target = highlightMessageId ?: return@LaunchedEffect
        if (flashMessageId == target) return@LaunchedEffect
        if (timeline.any { it.key == "m:$target" }) {
            jumpToMessageId = target
            flashMessageId = target
        }
    }
    LaunchedEffect(flashMessageId) {
        if (flashMessageId != null) {
            kotlinx.coroutines.delay(2_200)
            flashMessageId = null
        }
    }
    LaunchedEffect(jumpToMessageId, timeline.size) {
        val target = jumpToMessageId ?: return@LaunchedEffect
        val index = timeline.indexOfFirst { it.key == "m:$target" }
        if (index >= 0) {
            listState.animateScrollToItem(index)
            jumpToMessageId = null
        }
    }

    var actionsFor by remember { mutableStateOf<Message?>(null) }
    // #691: a sent text is the one message whose delete needs a sentence first.
    var deletingMessage by remember { mutableStateOf<Message?>(null) }
    val canDelete = canDeleteRecords(
        me.memberships.firstOrNull { it.company_id == companyId }?.role,
    )
    val canWrite = MemberRole.has(
        me.memberships.firstOrNull { it.company_id == companyId }?.role,
        Capability.CONVERSATIONS_NOTE,
    )
    var makeTaskFor by remember { mutableStateOf<Message?>(null) }
    var deletingFile by remember { mutableStateOf<AttachmentSummary?>(null) }
    var pickingFiles by remember { mutableStateOf(false) }
    // Saved, because the camera can close this app while it takes the photo.
    var addingFilesTo by rememberSaveable { mutableStateOf<String?>(null) }
    val noteIsFull = t("thread.attachLimitNote")
    val photoReadFailed = t("thread.photoReadFailed")
    val filePicker = rememberAttachmentPicker(
        mimeTypes = arrayOf("*/*"),
        onCameraError = { onNotice(photoReadFailed) },
        onPick = { uris ->
            addingFilesTo?.let { noteId ->
                val alreadyOnNote = controller.messages.find { it.id == noteId }?.attachments?.size ?: 0
                val staged = stageNoteFiles(context, uris, alreadyOnNote, locale)
                staged.problems.forEach(onNotice)
                controller.addFiles(noteId, staged.files)
            }
        },
    )
    var quoteDraftOpen by remember(controller.conversationId) { mutableStateOf(false) }
    // D221: an accepted quote leads to its booking and to being paid.
    var bookingTask by remember(controller.conversationId) { mutableStateOf<String?>(null) }
    var paymentPrefill by remember(controller.conversationId) { mutableStateOf<PaymentPrefill?>(null) }
    var canCharge by remember(controller.conversationId) { mutableStateOf(false) }
    bookingTask?.let { taskId ->
        Dialog(
            onDismissRequest = { bookingTask = null },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Planner(
                graph = graph,
                companyId = companyId,
                role = role,
                timezone = controller.company?.timezone,
                bookTask = taskId,
                onClose = { bookingTask = null },
                onOpenTask = {
                    bookingTask = null
                    onOpenTask?.invoke(it)
                },
            )
        }
    }

    // #520: is a visit or a task of this conversation today? "Today" is the DEVICE's
    // day, because the person tapping is standing somewhere and means their today,
    // not the workspace's.
    //
    // A failed read leaves it as it was, false to begin with. Offering it and
    // having the send find no visit would be worse than not offering it at all.
    var hasJobToday by remember(controller.conversationId) { mutableStateOf(false) }
    LaunchedEffect(controller.conversationId, controller.taskChangedTick) {
        runCatching {
            graph.tasksRepo.tasks(companyId, status = "open", conversationId = controller.conversationId)
        }.onSuccess { page ->
            val now = ZonedDateTime.now()
            hasJobToday = page.data.any { taskWhen(it, now)?.day == now.toLocalDate() }
        }
    }

    val callOrAskForMic: () -> Unit = {
        if (softphone.hasMicPermission()) {
            placeCall()
        } else {
            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    val newestFromOthers = newestNotMineId(controller.messages, me.user_id)
    var answeredCatchUp by remember(controller.conversationId) {
        mutableStateOf(readCatchUpAnswered(context, controller.conversationId))
    }
    val catchUpOffered = shouldOfferThreadSummaryFor(controller.messages, System.currentTimeMillis())
    val recapOpen = controller.visibleSummary != null || controller.summarizing
    val answerCatchUp = {
        newestFromOthers?.let {
            writeCatchUpAnswered(context, controller.conversationId, it)
            answeredCatchUp = it
        }
    }

    Column(Modifier.fillMaxSize()) {
        ThreadHeader(
            graph = graph,
            companyId = companyId,
            controller = controller,
            contactName = contactName,
            phoneLabel = formatPhone(detail.contact.phone_e164),
            members = controller.members,
            meUserId = me.user_id,
            canDelete = canDelete,
            canWrite = canWrite,
            onCatchUp = if (catchUpOffered && !recapOpen) {
                {
                    answerCatchUp()
                    controller.askForSummary()
                }
            } else {
                null
            },
            onBack = onBack,
            calling = placingCall,
            onCall = callOrAskForMic,
            onOpenContactPanel = { contactPanelOpen = true },
            onOpenGallery = onOpenGallery,
            onFind = { findOpen = true },
            onManageTags = { tagSheetOpen = true },
        )

        if (findOpen) {
            ThreadFindBar(
                initialQuery = findQuery.orEmpty(),
                initialMessage = highlightMessageId,
                find = { repo.findMessages(companyId, detail.id, it) },
                onJump = { findTarget = it },
                onClose = {
                    findOpen = false
                    findTarget = null
                },
            )
        }

        // #250: the classifier's only visible effect. It suppressed a push
        // and nothing else, so without this the thread simply went quiet for
        // a reason nobody could see. Above the snooze banner: "is this even
        // a customer" outranks "when does this come back".
        if (detail.spam_suspected_at != null) {
            SpamSuspectedBanner(
                reasons = detail.spam_signals.map { it.why },
                // Clearing it PATCHes the thread, which read_only cannot do.
                // Same resolution as viewerReadOnly further down; computed
                // here because that val is declared below this point.
                canAct = me.memberships.firstOrNull { it.company_id == companyId }?.role !=
                    MemberRole.READ_ONLY,
                onNotSpam = {
                    haptics.tap()
                    controller.clearSpamSuspicion()
                },
            )
        }

        // #293: a deferred thread says so IN PLACE, with a one-tap way back.
        // The alternative is opening a thread you snoozed, seeing nothing, and
        // finding it gone from the inbox again an hour later — a state the app
        // knew about and did not mention.
        detail.snoozed_until?.takeIf { isSnoozed(it) }?.let { until ->
            SnoozedBanner(
                label = snoozeReturnLabel(until, SnoozeLead.of(detail.snooze_kind), locale),
                onBringBack = {
                    haptics.tap()
                    controller.unsnooze()
                },
            )
        }

        if (controller.pinnedMessages.isNotEmpty()) {
            PinnedStack(
                conversationId = controller.conversationId,
                pinned = pinsNewestFirst(controller.pinnedMessages),
                onJump = { messageId ->
                    scope.launch {
                        if (controller.ensureMessageLoaded(messageId)) {
                            jumpToMessageId = messageId
                        }
                    }
                },
            )
        }

        // #247 — the catch-up, last in the strip stack and directly above the
        // messages it is about. Below spam/snooze/pinned deliberately: each of
        // those is a fact about the thread's standing, and this is a reading
        // aid. A summary must never sit above the question "is this even a
        // customer".
        ThreadSummaryCard(
            state = catchUpState(
                // The same rule the server enforces before it reserves
                // anything, so the control is absent rather than offering
                // something that answers "there was nothing to summarise".
                offered = shouldOfferThreadSummaryFor(controller.messages, System.currentTimeMillis()),
                reading = controller.summarizing,
                summary = controller.visibleSummary,
            ),
            onAsk = {
                haptics.tap()
                controller.askForSummary()
            },
            // The citation, made real. Reuses the pinned banner's jump exactly:
            // page back until the message is loaded, then flash it in place. A
            // line that could not be reached would make the attribution a
            // disclaimer, which is the one thing this card must not become.
            onOpenMessage = { messageId ->
                scope.launch {
                    if (controller.ensureMessageLoaded(messageId)) {
                        jumpToMessageId = messageId
                    }
                }
            },
            onHide = controller::hideSummary,
        )

        Box(Modifier.weight(1f)) {
            if (timeline.isEmpty()) {
                EmptyState(
                    title = t("thread.noMessages"),
                    icon = Icons.Outlined.ChatBubbleOutline,
                )
            } else {
                LazyColumn(
                    state = listState,
                    reverseLayout = true,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(timeline, key = { it.key }) { item ->
                        val flashed = item is TimelineItem.MessageItem &&
                            flashMessageId == item.message.id
                        val flashColor by animateColorAsState(
                            if (flashed) {
                                MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.45f)
                            } else {
                                Color.Transparent
                            },
                            animationSpec = tween(durationMillis = 600),
                            label = "search-flash",
                        )
                        // animateItem: NEWLY ARRIVING rows fade + settle in
                        // (medium-low springs); the initial cached paint lays
                        // out without animation, so data is never delayed.
                        Box(
                            Modifier
                                .animateItem()
                                .background(flashColor, MaterialTheme.shapes.medium),
                        ) {
                        when (item) {
                            is TimelineItem.MessageItem -> {
                                val message = item.message
                                MessageBubble(
                                    message = message,
                                    reaction = reactions[message.id],
                                    references = references,
                                    onSelectPhone = selectMessagePhone.takeIf { canLinkPhones },
                                    // #101 shared-inbox attribution: in a shared
                                    // inbox the first question about an
                                    // outbound text is who already answered
                                    // this customer, so sends carry the
                                    // teammate's name the way the web does.
                                    authorName = when (message.direction) {
                                        MessageDirection.NOTE ->
                                            message.sent_by_user_id?.let { names[it] }
                                                ?: t("thread.internalNote")

                                        // #725: an automated text names its
                                        // automation, never the owner it was
                                        // sent in the name of.
                                        MessageDirection.OUTBOUND ->
                                            messageSenderLabel(message, names, locale)

                                        else -> contactName
                                    },
                                    doneByName = message.done_by_user_id?.let { names[it] },
                                    // combinedClickable already performs the
                                    // long-press haptic — no manual heavy()
                                    // here or it would double-fire.
                                    onLongPress = { actionsFor = message },
                                    onRetry = { controller.retrySend(message.id) },
                                    onSendAgain = if (allowFailureActions) ({
                                        if (composer.text.isNotBlank() || composer.photos.isNotEmpty() ||
                                            composer.files.isNotEmpty()) {
                                            onNotice(finishDraftCopy)
                                        } else {
                                            composer.mode = ComposerMode.Text
                                            composer.onTextChange(message.body)
                                        }
                                    }) else null,
                                    onCall = if (allowFailureActions) callOrAskForMic else null,
                                    mintAttachmentUrl = { id ->
                                        repo.attachmentUrl(companyId, id).url
                                    },
                                    mintOriginalAttachmentUrl = { id ->
                                        repo.attachmentUrl(companyId, id, "original").url
                                    },
                                    onOpenAttachment = onOpenAttachment,
                                    onDeleteFile = if (canWrite) ({ deletingFile = it }) else null,
                                    gettingFiles = message.id in controller.notesGettingFiles,
                                    onOpenTask = onOpenTask,
                                )
                            }

                            is TimelineItem.PendingItem -> PendingBubble(
                                pending = item.pending,
                                onSendNow = {
                                    haptics.confirm()
                                    controller.retryQueued(item.pending.localId)
                                },
                                onDelete = { confirmDiscardQueued = item.pending },
                            )

                            is TimelineItem.EventItem -> {
                                // #465: an event that names a task or a message
                                // goes there. Resolved from the payload, so a
                                // line whose target was deleted (or whose
                                // message is not in this thread) stays inert
                                // rather than offering a tap that dead-ends.
                                val target = eventTargetOf(item.event)
                                val jumpable = target is EventTarget.JumpToMessage &&
                                    timeline.any { it.key == "m:${target.messageId}" }
                                val openable = target is EventTarget.OpenTask &&
                                    onOpenTask != null
                                val answeredSession = answeredCallSessionOf(item.event)
                                val voicemail = item.event.voicemail_task
                                EventLine(
                                    text = eventLine(item.event, names, contactName, locale),
                                    timeIso = item.event.created_at,
                                    eventType = item.event.type,
                                    transcript = voicemailTranscriptOf(item.event),
                                    voicemailIntake = item.event.voicemail_intake,
                                    trailing = if (answeredSession != null || voicemail != null) {
                                        {
                                            CallTaskButton(
                                                graph = graph,
                                                companyId = companyId,
                                                conversationId = controller.conversationId,
                                                callerName = contactName,
                                                sessionId = answeredSession,
                                                voicemailDraft = voicemail,
                                                onOpenTask = onOpenTask,
                                            )
                                        }
                                    } else null,
                                    clickLabel = when {
                                        openable -> t("thread.openTheTask")
                                        jumpable -> t("thread.goToMessage")
                                        else -> null
                                    },
                                    onClick = when {
                                        openable -> {
                                            {
                                                onOpenTask!!(
                                                    (target as EventTarget.OpenTask).taskId,
                                                )
                                            }
                                        }

                                        jumpable -> {
                                            {
                                                val id =
                                                    (target as EventTarget.JumpToMessage)
                                                        .messageId
                                                jumpToMessageId = id
                                                flashMessageId = id
                                            }
                                        }

                                        else -> null
                                    },
                                )
                            }

                            is TimelineItem.DayDivider -> DayDividerLine(item.label)
                        }
                        }
                    }
                    if (controller.loadingOlder) {
                        item(key = "loading-older") {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                contentAlignment = Alignment.Center,
                            ) { LoadingIndicator() }
                        }
                    }
                }
            }

            // "New message ↓" springs in instead of popping. Fully qualified:
            // the outer ColumnScope's extension shadows the top-level overload
            // inside this BoxScope and the DslMarker forbids calling it.
            androidx.compose.animation.AnimatedVisibility(
                visible = showNewPill || controller.awayFromNewest,
                enter = scaleIn(
                    animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
                    initialScale = 0.8f,
                ) + fadeIn(),
                exit = scaleOut(targetScale = 0.9f) + fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 12.dp),
            ) {
                val pillInteraction = remember { MutableInteractionSource() }
                Surface(
                    color = MaterialTheme.colorScheme.primary,
                    shape = RoundedCornerShape(50),
                    modifier = Modifier
                        .pressScale(pillInteraction)
                        .clickable(
                            interactionSource = pillInteraction,
                            indication = LocalIndication.current,
                        ) {
                            haptics.tap()
                            showNewPill = false
                            scope.launch {
                                controller.jumpToLatest()
                                listState.animateScrollToItem(0)
                            }
                        },
                ) {
                    Row(
                        Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            t(
                                if (controller.awayFromNewest) "thread.jumpToLatest"
                                else "thread.newMessagePill",
                            ),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onPrimary,
                        )
                        Icon(
                            Icons.Filled.KeyboardArrowDown,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onPrimary,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }
        }

        // #302 — who else is on this thread.
        //
        // The socket already holds this number's presence topic (it rides the
        // same lifecycle as the number topic), so opening a thread only has to
        // announce this viewer and keep announcing inside the TTL. A screen that
        // stops running stops speaking, and the viewer disappears for everybody
        // else on their next evaluation — no server, no cleanup job.
        val presenceByTopic by graph.realtime.presence.collectAsStateWithLifecycle()
        var presenceNow by remember(controller.conversationId) { mutableLongStateOf(System.currentTimeMillis()) }
        var typingUntil by remember(controller.conversationId) { mutableLongStateOf(0L) }
        val numberId = detail.phone_number_id

        LaunchedEffect(controller.conversationId, numberId, me.user_id) {
            fun announce(typing: Boolean) {
                graph.realtime.trackPresence(
                    numberId,
                    buildJsonObject {
                        put("user_id", me.user_id)
                        put("display_name", me.display_name)
                        put("conversation_id", controller.conversationId)
                        put("typing", typing)
                        put("at", System.currentTimeMillis())
                    },
                )
            }
            // The topic is joined for as long as this thread is open, and left
            // in the `finally` below — presence is per-thread, not per-number.
            graph.realtime.joinPresence(numberId)
            announce(false)
            try {
                while (true) {
                    delay(PRESENCE_HEARTBEAT_MS)
                    announce(System.currentTimeMillis() < typingUntil)
                    // Re-evaluate staleness even when no frame arrives: a viewer
                    // who simply stops speaking must leave the screen, and on a
                    // quiet thread nothing else would trigger that.
                    presenceNow = System.currentTimeMillis()
                }
            } finally {
                // Leaving the thread stops the announcement immediately rather
                // than letting the TTL expire — "promptly" is the acceptance
                // criterion, and 45 seconds of a ghost is not prompt.
                graph.realtime.untrackPresence(numberId)
                graph.realtime.leavePresence(numberId)
            }
        }

        // A second, faster tick purely for staleness. Cheap, and it fetches
        // nothing.
        LaunchedEffect(controller.conversationId) {
            while (true) {
                delay(5_000)
                presenceNow = System.currentTimeMillis()
            }
        }

        // COLLECTED, not read. `state.value` inside composition samples the
        // flow once and never recomposes on a change, so a socket that dropped
        // would leave the last viewers pinned to the thread forever — the exact
        // stale-presence failure the `healthy` gate exists to prevent.
        val realtimeState by graph.realtime.state.collectAsState()

        val viewers = viewersOf(
            entries = presenceEntries(
                presenceByTopic["realtime:company:$companyId:number:$numberId:presence"]
                    ?: emptyMap(),
            ),
            conversationId = controller.conversationId,
            selfUserId = me.user_id,
            now = presenceNow,
            // Presence we are no longer being told about is presence we must not
            // show. The realtime state IS the health signal.
            healthy = realtimeState is RealtimeState.Joined,
            locale = locale,
        )
        presenceLabel(viewers, locale)?.let { line ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(
                            if (viewers.any { it.typing }) MaterialTheme.colorScheme.secondary
                            else MaterialTheme.colorScheme.onSurfaceVariant,
                        ),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    line,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        // Composer (or gate banner + notes-only).
        val banner = selectComposerBanner(
            contactOptedOut = controller.threadOptedOut == true,
            contactOptOutSource = controller.threadOptOutSource,
            subscriptionStatus = controller.company?.subscription_status
                ?: com.loonext.android.core.model.SubscriptionStatus.ACTIVE,
            destinationCountry = Nanp.destinationCountry(detail.contact_phone_e164 ?: detail.contact.phone_e164),
            usApproved = controller.company?.let { usSendApproved(it) } ?: true,
            usTextingOff = controller.company?.let { usTextingOff(it) } ?: false,
            usage = controller.usage,
            // #396: a shared inbox means the person replying is often not the
            // person who read the request.
            optOutHint = detail.opt_out_hint_at != null,
            // #423: the carrier took an approved registration away.
            usSuspended = controller.company?.let { usSuspended(it) } ?: false,
            // #363: the reader's own level on THIS number — the one banner
            // about them rather than about the conversation.
            viewerLevel = detail.viewer_level,
            viewerReadOnly = viewerReadOnly,
        )

        ThreadActionCards {
            // #233: what this thread is about to say. Above the composer and below
            // the transcript, because a scheduled message is not a message — it has
            // no delivery status and may never become one, and putting it in the
            // history would mean a reader has to check a badge before believing
            // anything above the fold actually went. Rendered here rather than
            // inside the banner branch's `else` so a HELD text still says why:
            // a banner means something is wrong with sending, which is exactly when
            // a queued text is stuck and most needs saying out loud.
            // #244: above the scheduled strip, because this is the only thing on
            // the screen with a clock running on it — somebody is waiting for a
            // callback, and if nobody claims it the alert widens to the whole crew.
            AlertBanner(
                alert = detail.open_alert,
                viewerId = me.user_id,
                onClaim = { controller.acknowledgeAlert(it) },
                modifier = Modifier.padding(bottom = 6.dp),
            )

            ScheduledStrip(
                rows = controller.scheduled,
                clock = detail.destination_clock,
                onUpdate = controller::updateScheduled,
                onCancel = { controller.cancelScheduled(it) },
                modifier = Modifier.padding(bottom = 4.dp),
            )

            // #224: what this thread is owed, and the control that asks for more.
            // Above the composer for the same reason the scheduled strip is — it is
            // STATE, not history, and it changes without anybody here doing
            // anything.
            //
            // Never for a notes-only member: a note goes to the crew, a payment
            // request goes to the customer, and #106 says that member gets no
            // control the API would refuse. Web draws the same line.
            //
            // A VIEW-ONLY OBSERVER STILL SEES THE STRIP and is offered nothing on
            // it. #315 says read_only differs from a member in what it can DO, not
            // in what it sees, and what this thread is owed is a fact about the
            // conversation they are here to read.
            if (detail.viewer_level != "note") {
                ThreadPayments(
                    graph = graph,
                    companyId = companyId,
                    conversationId = controller.conversationId,
                    businessName = controller.company?.name,
                    messageLocale = MessageLocale.resolve(
                        detail.contact.locale,
                        controller.company?.locale,
                    ),
                    canAct = !viewerReadOnly,
                    onNotice = onNotice,
                    // The ask went out as an ordinary text, so the transcript has a
                    // message the timeline does not know about yet.
                    onSent = { controller.refreshAfterReconnect() },
                    modifier = Modifier.padding(bottom = 4.dp),
                    prefill = paymentPrefill,
                    onPrefillUsed = { paymentPrefill = null },
                    onCanCharge = { canCharge = it },
                )
                // #287: beside the payment strip because they are the same kind of
                // thing — state that changes without anybody here doing anything.
                ThreadQuotes(
                    graph = graph,
                    companyId = companyId,
                    conversationId = controller.conversationId,
                    // A booked task ends the offer to book it.
                    quoteChangedTick = controller.quoteChangedTick + controller.taskChangedTick,
                    canAct = !viewerReadOnly,
                    draftOpen = quoteDraftOpen && composer.mode == ComposerMode.Text,
                    onCloseDraft = { quoteDraftOpen = false },
                    currency = billingCurrencyOrNull(controller.company?.billing_currency) ?: BillingCurrency.USD,
                    onBook = { bookingTask = it },
                    onAskForPayment = if (canCharge) {
                        { paymentPrefill = PaymentPrefill(it.amount_cents, it.description) }
                    } else null,
                    onNotice = onNotice,
                    onSent = { controller.refreshAfterReconnect() },
                    modifier = Modifier.padding(bottom = 4.dp),
                )
            }
        }

        // #716: Lou's catch-up offer, one line beside the input. Answering it
        // (Recap or Not now) hides it until somebody else sends something newer.
        // Its state is declared at the top of this screen, where the
        // conversation menu can reach it too.
        if (catchUpHintShown(catchUpOffered, recapOpen, newestFromOthers, answeredCatchUp)) {
            CatchUpHint(
                onRecap = {
                    haptics.tap()
                    answerCatchUp()
                    controller.askForSummary()
                },
                onNotNow = {
                    haptics.tap()
                    answerCatchUp()
                },
                modifier = Modifier.padding(bottom = 4.dp),
            )
        }

        val capMultiplier = controller.company?.overageCapMultiplier
        val fix = banner?.let { bannerFix(it, role, capMultiplier) }
        var openingPayment by remember { mutableStateOf(false) }
        var confirmingOptIn by remember { mutableStateOf(false) }
        var raisingCap by remember { mutableStateOf(false) }
        val runFix: (BannerFix) -> Unit = { chosen ->
            when (chosen) {
                BannerFix.RemoveOptOut -> confirmingOptIn = true
                BannerFix.OpenBilling -> onOpenSettings(SettingsSection.Billing)
                BannerFix.AddUsTexting -> onOpenSettings(SettingsSection.Numbers)
                BannerFix.RaiseCap -> raisingCap = true
                BannerFix.UpdatePayment -> scope.launch {
                    openingPayment = true
                    try {
                        openExternal(context, SettingsRepository(graph.api).billingPortal(companyId).url)
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (cause: Exception) {
                        onNotice(cause.userMessage(locale))
                    } finally {
                        openingPayment = false
                    }
                }
            }
        }
        val hintAt = detail.opt_out_hint_at
        val bannerActions = buildList {
            if (fix != null) {
                add(BannerAction(fix.labelKey, enabled = !openingPayment) { runFix(fix) })
            }
            if (banner is ComposerBanner.OptOutHint && hintAt != null) {
                add(BannerAction("thread.optOutHintConfirm") { controller.resolveOptOutHint(hintAt, true) })
                add(BannerAction("thread.optOutHintDismiss") { controller.resolveOptOutHint(hintAt, false) })
            }
            // #106: calling is outreach like texting, so a notes-only member
            // gets no control the API would refuse.
            if (banner != null && offersCallInstead(banner) && detail.viewer_level == "text") {
                add(BannerAction("thread.callThemInstead") { placeCall() })
            }
        }
        if (confirmingOptIn) {
            RemoveOptOutDialog(controller, onDismiss = { confirmingOptIn = false })
        }
        nextCap(capMultiplier)?.takeIf { raisingCap }?.let { next ->
            RaiseCapDialog(
                current = capMultiplier,
                next = next,
                includedSegments = controller.usage?.included_segments ?: 0,
                save = { patch ->
                    SettingsRepository(graph.api).updateCompany(companyId, patch)
                    controller.refreshGates()
                },
                onDismiss = { raisingCap = false },
            )
        }

        ThreadComposer(
            state = composer,
            references = references,
            noteOnly = detail.viewer_level == "note",
            readOnly = viewerReadOnly,
            onNewQuote = if (detail.viewer_level == "text" && !viewerReadOnly) {
                { quoteDraftOpen = true }
            } else {
                null
            },
            hasJobToday = hasJobToday,
            onSendOnMyWay = { minutes ->
                scope.launch {
                    controller.sendText(
                        OnMyWay.text(
                            minutes,
                            OnMyWay.bodyFor(detail.contact.locale, controller.company?.locale),
                        ),
                        emptyList(),
                    )
                }
            },
            onTyping = {
                // #302: throttled, because the keystroke rate is not the
                // broadcast rate. The window is extended on every keystroke; the
                // heartbeat above carries it while it lasts.
                val now = System.currentTimeMillis()
                val wasQuiet = now >= typingUntil - TYPING_TTL_MS + TYPING_THROTTLE_MS
                typingUntil = now + TYPING_TTL_MS
                if (wasQuiet) {
                    graph.realtime.trackPresence(
                        numberId,
                        buildJsonObject {
                            put("user_id", me.user_id)
                            put("display_name", me.display_name)
                            put("conversation_id", controller.conversationId)
                            put("typing", true)
                            put("at", now)
                        },
                    )
                }
            },
            banner = banner,
            contactName = detail.contact.name,
            businessName = controller.company?.name,
            // #274: everything this side can answer honestly. The visit day and
            // time are the server's to resolve — a cached answer would be
            // confidently wrong the moment a teammate reschedules the task.
            contactAddress = detail.contact.address,
            senderName = me.display_name,
            // The number THIS conversation sends from, not whichever is first:
            // that is the one the customer replies to.
            ourNumberE164 = controller.company?.numbers
                ?.firstOrNull { it.id == detail.phone_number_id }
                ?.number_e164,
            // Reuse drafts already paid for until a message moves the thread.
            destinationClock = detail.destination_clock,
            onSetTheirTimezone = if (viewerReadOnly) {
                null
            } else {
                onOpenContact?.let { open -> { open(detail.contact.id) } }
            },
            draftCacheKey = DraftSuggestionsCache.keyOf(
                controller.conversationId,
                detail.last_message_at,
            ),
            // #274: most-used first. Somebody opening the picker is about to
            // send, and the reply they send twenty times a day should not be
            // wherever its name happens to fall.
            loadTemplates = { repo.templates(companyId, byUse = true).data },
            onOpenAiSettings = { onOpenSettings(SettingsSection.Ai) },
            bannerFix = fix,
            bannerActions = bannerActions,
            // #253: the honest banner told them exactly what is wrong; without
            // this it is still a dead end. Reads the recent-failure ring at TAP
            // time, not at render — the useful errors are the ones that happened
            // while the person was staring at the banner.
            onReportBanner = { banner ->
                val kind = bannerKind(banner)
                openExternal(
                    context,
                    supportMailto(
                        companyId = companyId,
                        companyName = controller.company?.name,
                        plan = controller.company?.plan,
                        appVersion = BuildConfig.VERSION_NAME,
                        // #228: the SUBJECT stays English on purpose — it is the
                        // inbox's index, and one failure reported from Montreal
                        // and from Calgary has to arrive under one heading. The
                        // body below is what the person reads, so it takes theirs.
                        subject = supportSubjectFor(kind),
                        situation = supportSituation(kind, locale),
                        recentErrors = RecentErrors.recentLines(),
                        locale = locale,
                    ),
                )
            },
            onSendText = { body, photos, templateId, templateEdited ->
                controller.sendText(body, photos, templateId, templateEdited)
            },
            onSaveNote = { body, files, mentionUserIds, workPhase ->
                val picked = composer.picked
                controller.saveNote(body, files, mentionUserIds, workPhase) {
                    // Put the picks back with the words: a restored draft that
                    // still reads "@Sam" must still be able to tell Sam.
                    composer.restore(body, emptyList(), files, picked)
                }
            },
            loadMentionableMembers = { controller.mentionableMembers() },
            // #408: the newest outbound in this thread, so the send boundary
            // can ask before landing on top of a colleague's answer. A note is
            // not a collision — it reaches no customer — so only outbound
            // counts here.
            lastOutbound = controller.messages
                .firstOrNull { it.direction == MessageDirection.OUTBOUND },
            memberName = { id ->
                controller.members.firstOrNull { it.user_id == id }
                    ?.display_name?.ifBlank { null }
            },
            meUserId = me.user_id,
            onNotice = onNotice,
            suggestReplies = { draft ->
                graph.aiRepo.suggestReplies(companyId, detail.id, draft)
            },
            // #507: the words come back for the member to read and edit; the
            // note itself is still written by the Save button below, through
            // the one note route that owns mentions, permissions and search.
            transcribeWrapUp = { audio, seconds ->
                wrapUpTranscriber.transcribe(companyId, detail.id, audio, seconds)
            },
            // #431: fire-and-forget on its own coroutine. A slow or failed
            // outcome report must never delay or fail the send it describes.
            reportAiOutcome = { feature, outcome ->
                scope.launch { graph.aiRepo.reportAiOutcome(companyId, feature, outcome) }
            },
            // #233: queue it instead of sending it. Withheld from a notes-only
            // or view-only member for the same reason the send path is — the
            // API would refuse it, and an affordance that only ever fails is
            // worse than no affordance.
            onScheduleSend = if (detail.viewer_level == "text" && !viewerReadOnly) {
                { body, sendAtIso, confirmed ->
                    controller.scheduleSend(body, sendAtIso, confirmed)
                }
            } else {
                null
            },
        )
    }

    actionsFor?.let { message ->
        MessageActionsSheet(
            message = message,
            onToggleDone = { controller.toggleDone(message) },
            onTogglePin = { controller.togglePin(message) },
            onRetry = { controller.retrySend(message.id) },
            onMakeTask = {
                actionsFor = null
                makeTaskFor = message
            },
            onAddFiles = if (canWrite) {
                {
                    actionsFor = null
                    if (message.attachments.size >= MAX_NOTE_FILES) {
                        onNotice(noteIsFull)
                    } else {
                        addingFilesTo = message.id
                        pickingFiles = true
                    }
                }
            } else {
                null
            },
            onCopied = { onNotice(copiedCopy) },
            onDelete = if (canDelete) {
                {
                    actionsFor = null
                    deletingMessage = message
                }
            } else {
                null
            },
            onDismiss = { actionsFor = null },
        )
    }
    if (pickingFiles) AddFilesSheet(filePicker, onDismiss = { pickingFiles = false })
    deletingFile?.let { file ->
        DeleteFileDialog(
            file = file,
            delete = controller::deleteFile,
            onDeleted = { deletingFile = null },
            onDismiss = { deletingFile = null },
        )
    }
    messagePhone?.takeIf { canLinkPhones }?.let { number ->
        AppSheet(onDismissRequest = { messagePhone = null }) {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp)) {
                CopyablePhoneNumber(number, style = MaterialTheme.typography.titleMedium)
                if (canContactPhone) {
                    SecondaryButton(compact = true, onClick = {
                        messagePhone = null
                        onDialPhone(number)
                    }) { Text(t("thread.callWithLoonext")) }
                    SecondaryButton(compact = true, onClick = {
                        messagePhone = null
                        onTextPhone(number)
                    }) { Text(t("thread.textPhoneNumber")) }
                }
            }
        }
    }
    deletingMessage?.let { message ->
        TrashSourceDialog(
            repository = repo.deletion,
            companyId = companyId,
            id = message.id,
            source = if (message.direction == MessageDirection.NOTE) TrashSource.NOTE else TrashSource.MESSAGE,
            sentTextNotice = if (message.customerStillHasCopy) t("thread.deleteTextBody", "name" to contactName) else null,
            onConfirm = { includeTasks ->
                haptics.reject()
                deletingMessage = null
                controller.deleteMessage(message, includeTasks)
            },
            onDismiss = { deletingMessage = null },
        )
    }
    makeTaskFor?.let { message ->
        NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = remember(message.id) {
                newTaskFromText(message, NewTaskCustomer(contactName, conversationId = controller.conversationId), locale)
            },
            onDismiss = { makeTaskFor = null },
            onOpenTask = onOpenTask,
            onCreated = { controller.taskMade(message, it) },
        )
    }

    if (contactPanelOpen) {
        ContactPanelSheet(
            graph = graph,
            companyId = companyId,
            controller = controller,
            references = references,
            members = controller.members,
            onOpenConversation = onOpenConversation?.let { open ->
                { conversationId ->
                    contactPanelOpen = false
                    open(conversationId)
                }
            },
            onOpenContact = onOpenContact?.let { open ->
                { contactId ->
                    contactPanelOpen = false
                    open(contactId)
                }
            },
            onOpenTask = onOpenTask?.let { open ->
                { taskId ->
                    contactPanelOpen = false
                    open(taskId)
                }
            },
            onDismiss = { contactPanelOpen = false },
            onCall = if (controller.threadOptedOut == true) null else {
                {
                    contactPanelOpen = false
                    callOrAskForMic()
                }
            },
            calling = placingCall,
            canAddLeadSource = canAddLeadSource(role),
        )
    }

    if (tagSheetOpen) {
        TagManageSheet(
            repo = repo,
            companyId = companyId,
            attached = detail.tags,
            // #298: a workspace that keeps a set list hides Create here rather
            // than failing it. Defaults to allowed while the company is still
            // loading — the server is the gate, and an affordance that flickers
            // off is worse than one that occasionally has to say no.
            mayCreate = controller.company?.tags_locked != true ||
                MemberRole.has(
                    me.memberships.firstOrNull { it.company_id == companyId }?.role,
                    Capability.SETTINGS_MANAGE,
                ),
            onAttach = { controller.attachTag(it) },
            onDetach = { controller.detachTag(it) },
            onDismiss = { tagSheetOpen = false },
        )
    }

    confirmDiscardQueued?.let { pending ->
        ConfirmDialog(
            title = t("thread.deleteQueuedTitle"),
            body = t("thread.deleteQueuedBody") + "\n\n“${pending.body}”",
            confirmLabel = t("common.delete"),
            onConfirm = {
                haptics.reject()
                controller.discardQueued(pending.localId)
                confirmDiscardQueued = null
            },
            onDismiss = {
                confirmDiscardQueued = null
            },
            dismissLabel = t("thread.keepIt"),
        )
    }
}

@Composable
private fun ThreadTagsRow(
    tags: List<com.loonext.android.core.model.Tag>,
    onManage: () -> Unit,
    onRemove: (com.loonext.android.core.model.Tag) -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        tags.forEach { tag ->
            Row(
                Modifier
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                    .padding(start = 10.dp, top = 4.dp, bottom = 4.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    tag.name,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Icon(
                    Icons.Filled.Close,
                    contentDescription = t("thread.removeTag", "name" to tag.name),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .padding(start = 2.dp)
                        .size(IconSize.Default)
                        .clickable { onRemove(tag) },
                )
            }
        }
        Row(
            Modifier
                .clickable(onClick = onManage)
                .padding(horizontal = 6.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                Icons.Filled.Sell,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Small),
            )
            Spacer(Modifier.width(4.dp))
            Text(
                if (tags.isEmpty()) t("thread.addTag") else t("thread.tags"),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

/** 38dp identity circle on the avatar tint (spec header grammar). */
@Composable
private fun HeaderAvatar(name: String?) {
    // #569: was a hand-rolled 38dp box with the glyph pinned at a literal 12.5.sp,
    // so the initials outgrew the circle at large OS text and clipped. The shared
    // component bounds the glyph; passing the literal keeps this pixel-identical at
    // the default font setting.
    //
    // It is worth naming why a clone existed at all: nothing connected the box size
    // to the glyph size, so there was no ratio to inherit and copying was easier
    // than parameterising. The component now takes both, which is what makes the
    // copies collapsible.
    InitialsAvatar(name = name, size = 38.dp, glyph = 12.5.sp)
}

@Composable
private fun ThreadHeader(
    graph: AppGraph,
    companyId: String,
    controller: ThreadController,
    contactName: String,
    phoneLabel: String,
    members: List<Member>,
    meUserId: String,
    canDelete: Boolean,
    /** `conversations.note`: status, assignment, pin, spam and block. */
    canWrite: Boolean,
    /** #716: null when the thread does not offer a catch-up. */
    onCatchUp: (() -> Unit)?,
    onBack: () -> Unit,
    calling: Boolean,
    onCall: () -> Unit,
    onOpenContactPanel: () -> Unit,
    onOpenGallery: () -> Unit,
    onFind: () -> Unit,
    onManageTags: () -> Unit,
) {
    val detail = controller.conversation ?: return
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val optedOutWord = t("thread.optedOut")
    val blockedWord = t("thread.blockedBadge")
    val mutedWord = t("thread.mutedBadge")
    var menuOpen by remember { mutableStateOf(false) }
    var newTaskOpen by remember { mutableStateOf(false) }
    var assigneeSheetOpen by remember { mutableStateOf(false) }
    var confirmOptOut by remember { mutableStateOf(false) }
    var confirmBlock by remember { mutableStateOf(false) }
    var confirmRevoke by remember { mutableStateOf(false) }
    var confirmDeleteConversation by remember { mutableStateOf(false) }

    // Paper pill header (spec 21/30): back · avatar · name + status line ·
    // ink call circle · overflow dots.
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 14.dp, end = 14.dp, top = 6.dp),
    ) {
        Row(
            Modifier.padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val backInteraction = remember { MutableInteractionSource() }
            Box(
                Modifier
                    .size(36.dp)
                    .pressScale(backInteraction)
                    .clip(CircleShape)
                    .clickable(
                        interactionSource = backInteraction,
                        indication = LocalIndication.current,
                        role = Role.Button,
                        onClick = onBack,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = t("common.back"),
                    modifier = Modifier.size(IconSize.Default),
                )
            }
            Spacer(Modifier.width(6.dp))

            // The identity block opens the contact panel sheet (#165); the
            // status line beneath the name anchors the status menu.
            // One stop for the contact: name, then status. Three separate clickables read
            // the status after the Call and More buttons that sit beside it.
            Row(
                Modifier
                    .weight(1f)
                    .clickable(role = Role.Button) { menuOpen = true },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                HeaderAvatar(contactName)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        contactName,
                        style = MaterialTheme.typography.titleSmall.copy(
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Box {
                        val assigneeName = members
                            .firstOrNull { it.user_id == detail.assigned_user_id }
                            ?.display_name?.ifBlank { null }
                            ?: detail.assigned_user_id?.let { t("thread.teammate") }
                        // #505 — the repeat-customer signal, on the surface the
                        // person replying is actually looking at. It lived only in
                        // the contact panel, which opens on a tap nobody takes
                        // mid-reply.
                        //
                        // On this line rather than beside the name, which is where
                        // web puts it. The phone header's identity column is about
                        // 142dp on a 360dp device, and an unweighted chip in a Row
                        // is measured BEFORE the weighted name — so a long count at
                        // a large system font scale could squeeze the contact's
                        // name to nothing. This line already ellipsizes, already
                        // joins secondary facts with " · ", and cannot push
                        // anything off screen.
                        //
                        // FIRST in the string, so it is the last thing truncation
                        // takes: a tech in a truck is exactly who this is for, and
                        // the narrow screen is exactly where it would be lost.
                        //
                        // The count comes from the contact DETAIL read (the same
                        // `controller.contact` the opted-out marker below uses) —
                        // the conversation embed carries no relationship summary,
                        // and reading a defaulted 0 off it would badge nobody.
                        val repeatBadge =
                            contactRepeatBadge(controller.contact?.conversation_count, locale)
                        val subtitle = buildString {
                            // Absent entirely below two conversations: a first-time
                            // caller's header is what it always was.
                            if (repeatBadge != null) {
                                append(repeatBadge)
                                append(" · ")
                            }
                            append(statusLabel(detail.status, locale))
                            append(" · ")
                            append(assigneeName ?: phoneLabel)
                            if (controller.threadOptedOut == true) {
                                append(" · ")
                                append(optedOutWord)
                            }
                            if (controller.blockedSender != null) {
                                append(" · ")
                                append(blockedWord)
                            }
                            if (detail.muted) {
                                append(" · ")
                                append(mutedWord)
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier
                                    .size(6.dp)
                                    .background(
                                        if (isDarkTheme()) BrandColor.Lime
                                        else BrandColor.LimeBright,
                                        CircleShape,
                                    ),
                            )
                            Spacer(Modifier.width(5.dp))
                            if (assigneeName != null) {
                                InitialsAvatar(assigneeName, size = 18.dp, glyph = 7.sp, memberId = detail.assigned_user_id)
                                Spacer(Modifier.width(4.dp))
                            }
                            Text(
                                subtitle,
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }

            // #565: the thread an urgent notification opens has to say it is
            // one. OUTSIDE the weighted identity column, deliberately, and the
            // #505 warning about unweighted chips squeezing the name does not
            // apply: that badge is a variable-length count on EVERY thread,
            // this is a fixed word on a rare one, and when a thread is urgent
            // the mark outranks reading the customer's surname in full. It
            // clears when the thread is closed, same as the inbox row, from the
            // same shared rule.
            if (isConversationFlaggedUrgent(detail.emergency_at, detail.closed_at)) {
                Spacer(Modifier.width(6.dp))
                UrgentBadge()
            }
            Spacer(Modifier.width(8.dp))

            IconButton(onClick = onFind) {
                Icon(Icons.Outlined.Search, contentDescription = t("thread.findInThread"))
            }

            val callInteraction = remember { MutableInteractionSource() }
            Box(
                Modifier
                    .size(44.dp)
                    .pressScale(callInteraction)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary)
                    .clickable(
                        interactionSource = callInteraction,
                        indication = LocalIndication.current,
                        enabled = !calling && controller.threadOptedOut != true,
                        role = Role.Button,
                        onClick = onCall,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                // Icon ⇄ in-flight loader morph instead of a hard swap.
                AnimatedContent(
                    targetState = calling,
                    transitionSpec = {
                        (scaleIn(initialScale = 0.6f) + fadeIn()) togetherWith
                            (scaleOut(targetScale = 0.6f) + fadeOut())
                    },
                    label = "call-state",
                ) { inFlight ->
                    if (inFlight) {
                        LoadingIndicator(
                            modifier = Modifier.size(20.dp),
                            color = MaterialTheme.colorScheme.onPrimary,
                        )
                    } else {
                        Icon(
                            Icons.Filled.Call,
                            contentDescription = t("thread.callContact", "name" to contactName),
                            tint = MaterialTheme.colorScheme.onPrimary,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }

            // Overflow (assignee moved here — the status line names them).
            Box {
                val moreInteraction = remember { MutableInteractionSource() }
                Box(
                    Modifier
                        .size(36.dp)
                        .pressScale(moreInteraction)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = moreInteraction,
                            indication = LocalIndication.current,
                            role = Role.Button,
                        ) { menuOpen = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.MoreHoriz,
                        contentDescription = t("thread.more"),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
        }
    }

    if (newTaskOpen) {
        NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = NewTaskStart(
                customer = NewTaskCustomer(
                    name = controller.contact?.name?.trim().takeUnless { it.isNullOrEmpty() }
                        ?: controller.contact?.phone_e164?.let(::formatPhone),
                    conversationId = detail.id,
                ),
            ),
            onDismiss = { newTaskOpen = false },
        )
    }

    if (menuOpen) {
        ConversationSheet(
            controller = controller,
            detail = detail,
            members = members,
            onCatchUp = onCatchUp?.let { ask ->
                {
                    menuOpen = false
                    ask()
                }
            },
            onNewTask = {
                menuOpen = false
                newTaskOpen = true
            },
            // Leaving a thread unread means leaving it: opening it again reads it.
            onMarkUnread = {
                menuOpen = false
                controller.markUnread()
                onBack()
            },
            canWrite = canWrite,
            onOpenContactPanel = {
                menuOpen = false
                onOpenContactPanel()
            },
            onAssign = {
                menuOpen = false
                assigneeSheetOpen = true
            },
            onOpenGallery = {
                menuOpen = false
                onOpenGallery()
            },
            onManageTags = {
                menuOpen = false
                onManageTags()
            },
            onOptOut = {
                menuOpen = false
                confirmOptOut = true
            },
            onRevokeOptOut = {
                menuOpen = false
                confirmRevoke = true
            },
            onBlock = {
                menuOpen = false
                confirmBlock = true
            },
            onDeleteConversation = if (canDelete) {
                {
                    menuOpen = false
                    confirmDeleteConversation = true
                }
            } else {
                null
            },
            onDismiss = { menuOpen = false },
        )
    }

    if (assigneeSheetOpen) {
        AssigneePickerSheet(
            members = members,
            meUserId = meUserId,
            selectedUserId = detail.assigned_user_id,
            onPick = { userId ->
                assigneeSheetOpen = false
                if (userId != detail.assigned_user_id) {
                    haptics.confirm()
                    controller.setAssignee(userId)
                }
            },
            onDismiss = { assigneeSheetOpen = false },
        )
    }

    if (confirmOptOut) {
        ConfirmDialog(
            title = t("thread.optOutTitle"),
            body = t("thread.optOutBody"),
            confirmLabel = t("thread.optOut"),
            onConfirm = {
                haptics.reject()
                confirmOptOut = false
                controller.setThreadOptOut(enabled = true)
            },
            onDismiss = {
                confirmOptOut = false
            },
        )
    }
    if (confirmBlock) {
        ConfirmDialog(
            title = t("thread.blockTitle"),
            body = t("thread.blockBody"),
            confirmLabel = t("thread.blockConfirm"),
            onConfirm = {
                haptics.reject()
                confirmBlock = false
                controller.blockNumber()
            },
            onDismiss = {
                confirmBlock = false
            },
        )
    }
    if (confirmDeleteConversation) {
        ConfirmDialog(
            title = t("thread.deleteConversationTitle"),
            body = t("thread.deleteConversationBody", "name" to contactName),
            confirmLabel = t("thread.deleteConfirm"),
            onConfirm = {
                haptics.reject()
                confirmDeleteConversation = false
                controller.deleteConversation()
            },
            onDismiss = {
                confirmDeleteConversation = false
            },
            destructive = true,
        )
    }
    if (confirmRevoke) {
        RemoveOptOutDialog(controller, onDismiss = { confirmRevoke = false })
    }
}

@Composable
private fun RemoveOptOutDialog(controller: ThreadController, onDismiss: () -> Unit) {
    val haptics = rememberHaptics()
    ConfirmDialog(
        title = t("thread.revokeTitle"),
        body = t("thread.revokeBody"),
        confirmLabel = t("thread.removeOptOut"),
        onConfirm = {
            haptics.confirm()
            onDismiss()
            controller.setThreadOptOut(enabled = false)
        },
        onDismiss = onDismiss,
    )
}

/** Asks first: a higher cap lets this month's bill grow. */
@Composable
private fun RaiseCapDialog(
    current: Double?,
    next: Double,
    includedSegments: Long,
    save: suspend (JsonObject) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val change = describeCapChange(current, next, includedSegments, locale)
    ConfirmDialog(
        title = change.title,
        body = change.summary,
        confirmLabel = t("thread.raiseCap"),
        pending = saving,
        error = error,
        onDismiss = onDismiss,
        onConfirm = {
            saving = true
            error = null
            scope.launch {
                try {
                    save(buildJsonObject { put("overage_cap_multiplier", next) })
                    haptics.confirm()
                    onDismiss()
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    saving = false
                }
            }
        },
    )
}

/** Active-member picker with an Unassigned entry. */
@Composable
private fun AssigneePickerSheet(
    members: List<Member>,
    meUserId: String,
    selectedUserId: String?,
    onPick: (String?) -> Unit,
    onDismiss: () -> Unit,
) {
    AppSheet(onDismissRequest = onDismiss) {
        // #180 contract: sheet roots scroll so rows are reachable at ANY
        // viewport height (inert on tall screens).
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            Text(
                t("thread.assignTo"),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable { onPick(null) }
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    t("thread.unassigned"),
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.weight(1f),
                )
                if (selectedUserId == null) {
                    Icon(
                        Icons.Filled.Check,
                        contentDescription = t("thread.selected"),
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            members.filter { it.deactivated_at == null }.forEach { member ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { onPick(member.user_id) }
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    InitialsAvatar(member.display_name.ifBlank { null }, size = 30.dp, memberId = member.user_id)
                    Spacer(Modifier.width(12.dp))
                    Text(
                        member.display_name.ifBlank { t("thread.teammate") } +
                            if (member.user_id == meUserId) t("thread.youSuffix") else "",
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.weight(1f),
                    )
                    if (selectedUserId == member.user_id) {
                        Icon(
                            Icons.Filled.Check,
                            contentDescription = t("thread.selected"),
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
            }
            Spacer(Modifier.size(24.dp))
        }
    }
}

/**
 * #250 — "this looks like a robotext", said out loud rather than acted on.
 *
 * Every genuine new customer is an unknown sender with no prior outbound,
 * because that is what a new lead IS. So the classifier never hides a
 * thread; it suppresses one push and shows this. The reasons are the
 * server's own sentences, rendered verbatim — a verdict somebody cannot
 * check is one they learn to dismiss.
 */
@Composable
private fun SpamSuspectedBanner(
    reasons: List<String>,
    canAct: Boolean,
    onNotSpam: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 5.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                Icons.Outlined.Info,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Small),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                t("thread.spamTitle"),
                style = MaterialTheme.typography.labelMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f),
            )
            if (canAct) {
                SecondaryButton(onClick = onNotSpam, compact = true) { Text(t("thread.notSpam")) }
            }
        }
        Text(
            t("thread.spamBody"),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
        reasons.forEach { why ->
            Text(
                why,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

/**
 * #293 — "Back Thursday, 8:00 AM · Bring back". One line, the same shape as the
 * pinned banner so a second in-thread status strip does not invent a second
 * visual language, and the whole strip is the tap target: at this point there
 * is exactly one thing a person wants from it.
 */
@Composable
private fun SnoozedBanner(label: String, onBringBack: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 5.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .clickable(onClick = onBringBack)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            Icons.Outlined.Schedule,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Small),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        Text(
            t("thread.bringBack"),
            style = MaterialTheme.typography.labelMedium.copy(
                fontWeight = FontWeight.SemiBold,
            ),
            color = MaterialTheme.colorScheme.primary,
        )
    }
}

/**
 * The conversation menu + info sheet (founder: "a proper card like the
 * filters, at the bottom, with nice controls" — replaces BOTH header
 * dropdowns). Identity on top (tap-through to the full contact panel), the
 * status as segmented pills, then assign/pin/gallery/spam/opt-out rows, and
 * the timeline visibility toggles.
 */
@Composable
private fun ConversationSheet(
    controller: ThreadController,
    detail: com.loonext.android.core.model.ConversationDetail,
    members: List<Member>,
    /** #716: null when the thread does not offer a catch-up. */
    onCatchUp: (() -> Unit)?,
    onOpenContactPanel: () -> Unit,
    onAssign: () -> Unit,
    onOpenGallery: () -> Unit,
    onManageTags: () -> Unit,
    onNewTask: () -> Unit,
    onMarkUnread: () -> Unit,
    onOptOut: () -> Unit,
    onRevokeOptOut: () -> Unit,
    onBlock: () -> Unit,
    /** #691: null when the member lacks records.delete. */
    onDeleteConversation: (() -> Unit)?,
    canWrite: Boolean,
    onDismiss: () -> Unit,
) {
    val contact = controller.contact
    val actions = conversationActions(
        ConversationActionsInput(
            // The thread being open IS the read state: leaving it unread is the one choice.
            unread = false,
            closed = detail.status == ConversationStatus.CLOSED,
            pinned = detail.pinned_at != null,
            deferred = detail.snoozed_until?.let { isSnoozed(it) } == true,
            muted = detail.muted,
            followed = detail.followed,
            spam = detail.is_spam,
            blocked = controller.blockedSender != null,
            optOut = controller.threadOptedOut?.let {
                OptOutState(
                    optedOut = it,
                    carrierEnforced = isCarrierEnforcedOptOut(controller.threadOptOutSource),
                )
            },
            viewer = RecordViewer(canWrite = canWrite, canDelete = onDeleteConversation != null),
            allowedActions = detail.allowed_actions,
            hasMembers = members.isNotEmpty(),
            surface = ConversationSurface(
                canOpen = false,
                hasGallery = true,
                hasCatchUp = onCatchUp != null,
                hasNewTask = true,
            ),
        ),
    )
    val contactName = controller.contact?.name
        ?: controller.contact?.phone_e164?.let(::formatPhone)
        ?: t("thread.contactFallback")
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    AppSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Identity → full contact panel.
            Surface(
                onClick = onOpenContactPanel,
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surface,
            ) {
                Row(
                    Modifier.padding(horizontal = 15.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    InitialsAvatar(contactName, size = 40.dp)
                    Spacer(Modifier.width(11.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            contactName,
                            style = MaterialTheme.typography.titleSmall.copy(fontSize = 14.sp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            controller.contact?.phone_e164?.let(::formatPhone) ?: "",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text(
                        t("thread.viewContact"),
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        color = MaterialTheme.colorScheme.secondary,
                    )
                }
            }

            ThreadTagsRow(
                tags = detail.tags,
                onManage = onManageTags,
                onRemove = {
                    haptics.tap()
                    controller.detachTag(it)
                },
            )

            // #712: the sheet draws the conversation's one action list, in its order.
            // Close and reopen are the status pills; snooze, unsnooze and follow-up are
            // the deferral card; everything else is a row.
            val assignee = members
                .firstOrNull { it.user_id == detail.assigned_user_id }
                ?.display_name?.ifBlank { null }
            conversationSheetBlocks(actions).forEach { block ->
                when (block) {
                    SheetBlock.Status -> StatusPills(detail, controller, haptics, locale, onDismiss)
                    // #293: deferral is a CHOICE (which "later"), not a toggle, so
                    // it keeps its own card rather than folding four presets into
                    // the one-tap rows.
                    SheetBlock.Deferral ->
                        SnoozeSection(detail = detail, controller = controller, onDismiss = onDismiss)
                    is SheetBlock.Rows -> Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surface,
                    ) {
                        Column {
                            block.actions.forEachIndexed { index, action ->
                                if (index > 0) {
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                }
                                ConversationSheetRow(
                                    action = action,
                                    assignee = assignee,
                                    controller = controller,
                                    detail = detail,
                                    haptics = haptics,
                                    onCatchUp = onCatchUp,
                                    onNewTask = onNewTask,
                                    onAssign = onAssign,
                                    onOpenGallery = onOpenGallery,
                                    onMarkUnread = onMarkUnread,
                                    onOptOut = onOptOut,
                                    onRevokeOptOut = onRevokeOptOut,
                                    onBlock = onBlock,
                                    onDeleteConversation = onDeleteConversation,
                                    onDismiss = onDismiss,
                                )
                            }
                        }
                    }
                }
            }

            // Timeline visibility.
            Surface(
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surface,
            ) {
                Column {
                    SheetToggleRow(
                        icon = Icons.Outlined.ChatBubbleOutline,
                        label = t("thread.showMessages"),
                        checked = controller.filter.messages,
                        onToggle = {
                            haptics.tap()
                            controller.filter = controller.filter.toggledMessages()
                        },
                    )
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    SheetToggleRow(
                        icon = Icons.Outlined.Lock,
                        label = t("thread.showNotes"),
                        checked = controller.filter.notes,
                        onToggle = {
                            haptics.tap()
                            controller.filter = controller.filter.toggledNotes()
                        },
                    )
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    SheetToggleRow(
                        icon = Icons.Outlined.Info,
                        label = t("thread.showEvents"),
                        checked = controller.filter.events,
                        onToggle = {
                            haptics.tap()
                            controller.filter = controller.filter.toggledEvents()
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun StatusPills(
    detail: com.loonext.android.core.model.ConversationDetail,
    controller: ThreadController,
    haptics: Haptics,
    locale: String,
    onDismiss: () -> Unit,
) {
    Column {
        SectionLabel(t("thread.statusHeading"), modifier = Modifier.padding(start = 6.dp, bottom = 7.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            listOf(
                ConversationStatus.NEW,
                ConversationStatus.OPEN,
                ConversationStatus.WAITING,
                ConversationStatus.CLOSED,
            ).filter { status ->
                // #722: a move the server would refuse is not offered.
                status == detail.status ||
                    detail.allowed_actions.allows(ConversationAllowed.statusMove(detail.status, status))
            }.forEach { status ->
                val selected = detail.status == status
                Surface(
                    onClick = {
                        if (!selected) {
                            haptics.tap()
                            controller.setStatus(status)
                        }
                        onDismiss()
                    },
                    shape = CircleShape,
                    color = if (selected) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.surface
                    },
                    contentColor = if (selected) {
                        MaterialTheme.colorScheme.onPrimary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                ) {
                    Text(
                        statusLabel(status, locale),
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        modifier = Modifier.padding(
                            horizontal = 13.dp,
                            vertical = 8.dp,
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun ConversationSheetRow(
    action: RecordAction,
    assignee: String?,
    controller: ThreadController,
    detail: com.loonext.android.core.model.ConversationDetail,
    haptics: Haptics,
    onCatchUp: (() -> Unit)?,
    onNewTask: () -> Unit,
    onAssign: () -> Unit,
    onOpenGallery: () -> Unit,
    onMarkUnread: () -> Unit,
    onOptOut: () -> Unit,
    onRevokeOptOut: () -> Unit,
    onBlock: () -> Unit,
    onDeleteConversation: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    val label = t(action.labelKey)
    when (action.id) {
        ConversationActionId.MARK_READ, ConversationActionId.MARK_UNREAD -> SheetActionRow(
            icon = if (action.id == ConversationActionId.MARK_READ) {
                Icons.Outlined.MarkEmailRead
            } else {
                Icons.Outlined.MarkEmailUnread
            },
            label = label,
            onClick = onMarkUnread,
        )
        ConversationActionId.ASSIGN -> SheetActionRow(
            icon = Icons.Outlined.PersonAdd,
            label = assignee?.let { t("thread.assignedTo", "name" to it) } ?: label,
            onClick = onAssign,
        )
        // #465: pinned and spam are STATES, drawn and named as such.
        ConversationActionId.PIN -> SheetToggleRow(
            icon = Icons.Outlined.PushPin,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.toggleConversationPin()
                onDismiss()
            },
        )
        ConversationActionId.CATCH_UP -> SheetActionRow(
            icon = LouIcon,
            label = label,
            onClick = { onCatchUp?.invoke() },
        )
        ConversationActionId.NEW_TASK -> SheetActionRow(
            icon = Icons.Outlined.AddTask,
            label = label,
            onClick = onNewTask,
        )
        // #694: mute and follow are this member's own.
        ConversationActionId.MUTE, ConversationActionId.UNMUTE ->
            MuteRows(controller, detail, haptics, onDismiss)
        ConversationActionId.FOLLOW -> SheetToggleRow(
            icon = Icons.Outlined.NotificationAdd,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.setFollowed(!detail.followed)
                onDismiss()
            },
        )
        ConversationActionId.ATTACHMENTS -> SheetActionRow(
            icon = Icons.Outlined.PhotoLibrary,
            label = label,
            onClick = onOpenGallery,
        )
        ConversationActionId.SPAM -> SheetToggleRow(
            icon = Icons.Outlined.Report,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.setSpam(!detail.is_spam)
                onDismiss()
            },
        )
        // #696: a block sends this number's future texts and calls straight to
        // spam. Unblocking needs no confirmation: it only lets the next one through.
        ConversationActionId.UNBLOCK -> SheetActionRow(
            icon = Icons.Outlined.Undo,
            label = label,
            onClick = {
                onDismiss()
                controller.unblockNumber()
            },
        )
        ConversationActionId.BLOCK -> SheetActionRow(
            icon = Icons.Outlined.Block,
            label = label,
            onClick = onBlock,
        )
        ConversationActionId.DELETE -> SheetActionRow(
            icon = Icons.Outlined.Delete,
            label = label,
            destructive = true,
            onClick = { onDeleteConversation?.invoke() },
        )
        // #407: a STOP the customer sent is a CARRIER block, and only they can lift
        // it. So the row becomes a note, which the customer acts on, not an undo we
        // cannot honour.
        ConversationActionId.CARRIER_STOP -> SheetNote(label)
        ConversationActionId.OPT_IN -> SheetActionRow(
            icon = Icons.Outlined.Undo,
            label = label,
            onClick = onRevokeOptOut,
        )
        ConversationActionId.OPT_OUT -> SheetActionRow(
            icon = Icons.Outlined.Block,
            label = label,
            onClick = onOptOut,
        )
    }
}

/**
 * A row that says something rather than doing something (#407).
 *
 * Deliberately NOT a disabled SheetActionRow: a greyed-out row still reads as
 * an action somebody could earn, and the whole point here is that this one is
 * not ours to take at all. Same metrics as its tappable sibling so the sheet
 * keeps its rhythm; muted, smaller and wrapping so it never reads as pressable.
 */
@Composable
private fun SheetNote(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 15.dp, vertical = 13.dp),
    )
}

@Composable
private fun SheetActionRow(
    icon: ImageVector,
    label: String,
    destructive: Boolean = false,
    /** #710: a line under the label saying what the row does. */
    supporting: String? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 15.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // #465: these rows were text-only, so assign, pin and spam all read as
        // one undifferentiated list. The icon is the fastest way to find the
        // row you came for, and the message sheet has always had one.
        Icon(
            icon,
            contentDescription = null,
            tint = if (destructive) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Default),
        )
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Medium,
                ),
                color = if (destructive) MaterialTheme.colorScheme.error else Color.Unspecified,
            )
            if (supporting != null) {
                Text(
                    supporting,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/**
 * First-fetch stand-in in the thread's own grammar: alternating bubble
 * shapes shimmering where messages will land. Failed states render
 * elsewhere; with cache-first paints this appears once per conversation.
 */
@Composable
private fun ThreadSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.Bottom,
    ) {
        ThreadSkeletonBubble(inbound = true, width = 214.dp)
        ThreadSkeletonBubble(inbound = false, width = 168.dp)
        ThreadSkeletonBubble(inbound = false, width = 236.dp)
        ThreadSkeletonBubble(inbound = true, width = 148.dp)
        ThreadSkeletonBubble(inbound = true, width = 246.dp)
        ThreadSkeletonBubble(inbound = false, width = 190.dp)
    }
}

/** One shimmering bubble in the tail-corner grammar of the real timeline. */
@Composable
private fun ThreadSkeletonBubble(inbound: Boolean, width: Dp) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp),
        horizontalAlignment = if (inbound) Alignment.Start else Alignment.End,
    ) {
        SkeletonBlock(
            width = width,
            height = 44.dp,
            shape = if (inbound) RoundedCornerShape(20.dp, 20.dp, 20.dp, 6.dp)
            else RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp),
        )
    }
}

@Composable
private fun MuteRows(
    controller: ThreadController,
    detail: com.loonext.android.core.model.ConversationDetail,
    haptics: Haptics,
    onDismiss: () -> Unit,
) {
    var choosing by remember { mutableStateOf(false) }
    if (detail.muted) {
        SheetActionRow(
            icon = Icons.Outlined.Notifications,
            label = t("thread.unmute"),
            onClick = {
                haptics.tap()
                onDismiss()
                controller.unmute()
            },
        )
    } else {
        SheetActionRow(
            icon = Icons.Outlined.NotificationsOff,
            label = t("thread.muteMenu"),
            // #710: Mute reads like Snooze; say what it keeps and what it drops.
            supporting = t("thread.muteHint"),
            onClick = { choosing = !choosing },
        )
        if (choosing) {
            listOf(
                "1h" to "thread.mute1h",
                "8h" to "thread.mute8h",
                "1w" to "thread.mute1w",
                "forever" to "thread.muteForever",
            ).forEach { (duration, labelKey) ->
                SheetActionRow(
                    icon = Icons.Outlined.Schedule,
                    label = t(labelKey),
                    onClick = {
                        haptics.tap()
                        onDismiss()
                        controller.mute(duration)
                    },
                )
            }
        }
    }
}

@Composable
private fun SheetToggleRow(
    icon: ImageVector,
    label: String,
    checked: Boolean,
    onToggle: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .semantics { toggleableState = ToggleableState(checked) }
            .clickable(onClick = onToggle)
            .padding(horizontal = 15.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = if (checked) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Default),
        )
        Spacer(Modifier.width(13.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium.copy(
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Medium,
            ),
            modifier = Modifier.weight(1f),
        )
        // #465: the box is drawn in BOTH states. A mark that appears only when
        // on leaves an unchecked row identical to the action rows above it,
        // which is the whole complaint.
        Icon(
            if (checked) Icons.Outlined.CheckBox else Icons.Outlined.CheckBoxOutlineBlank,
            contentDescription = null,
            tint = if (checked) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
            modifier = Modifier.size(IconSize.Default),
        )
    }
}
