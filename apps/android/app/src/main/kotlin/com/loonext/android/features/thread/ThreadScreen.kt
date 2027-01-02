package com.loonext.android.features.thread

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.key
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import com.loonext.android.core.time.zoneOf
import com.loonext.android.features.compose.BannerAction
import com.loonext.android.features.compose.BannerFix
import com.loonext.android.features.compose.ComposerBanner
import com.loonext.android.features.compose.bannerFix
import com.loonext.android.features.compose.nextCap
import com.loonext.android.features.compose.offersCallInstead
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.features.settings.describeCapChange
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.showUndo
import android.Manifest
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.features.settings.TrashSource
import com.loonext.android.features.settings.TrashSourceDialog
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.canDeleteFile
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.model.customerStillHasCopy
import com.loonext.android.core.model.shouldOfferThreadSummaryFor
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.core.model.workers
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.features.attachments.openOriginal
import com.loonext.android.features.compose.bannerKind
import com.loonext.android.features.settings.openExternal
import com.loonext.android.ui.common.LocalOpenTrash
import com.loonext.android.features.settings.SupportMessageSheet
import com.loonext.android.features.tasks.BookTaskSheet
import com.loonext.android.features.tasks.ReferenceSource
import com.loonext.android.features.tasks.ReferenceTarget
import com.loonext.android.features.tasks.rememberReferenceSource
import com.loonext.android.features.tasks.NewTaskCustomer
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.NewTaskStart
import com.loonext.android.features.tasks.newTaskFromText
import com.loonext.android.core.realtime.PRESENCE_HEARTBEAT_MS
import com.loonext.android.core.realtime.RealtimeState
import com.loonext.android.core.realtime.TYPING_THROTTLE_MS
import com.loonext.android.core.realtime.TYPING_TTL_MS
import com.loonext.android.core.realtime.presenceEntries
import com.loonext.android.core.realtime.presenceLabel
import com.loonext.android.core.realtime.teammateEntries
import com.loonext.android.core.realtime.viewersOf
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerMode
import com.loonext.android.features.compose.IncomingShare
import com.loonext.android.features.compose.stageIncomingShare
import com.loonext.android.features.compose.DraftSuggestionsCache
import com.loonext.android.features.compose.Nanp
import com.loonext.android.features.compose.MAX_NOTE_FILES
import com.loonext.android.features.compose.ThreadComposer
import com.loonext.android.features.compose.WrapUpTranscriber
import com.loonext.android.features.compose.rememberAttachmentPicker
import com.loonext.android.features.compose.rememberComposerState
import com.loonext.android.features.compose.selectComposerBanner
import com.loonext.android.features.compose.stageNoteFiles
import com.loonext.android.features.compose.prepareNoteFiles
import com.loonext.android.features.compose.usSendApproved
import com.loonext.android.features.compose.usSuspended
import com.loonext.android.features.compose.usTextingOff
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.isOwnNote
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.accentMark
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import androidx.compose.ui.platform.LocalView
import com.loonext.android.features.tasks.RunLateSheet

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
    onOpenCall: ((sessionId: String) -> Unit)? = null,
    /** Search-result jump: scroll to this message and flash it briefly. */
    highlightMessageId: String? = null,
    /** Open a settings page: what the business does, under the drafts, or the fix for a blocked text. */
    onOpenSettings: (SettingsSection) -> Unit = {},
    /** #465: open the full contact screen from the conversation panel. */
    onOpenContact: ((contactId: String) -> Unit)? = null,
    findQuery: String? = null,
    incomingShare: IncomingShare? = null,
    onShareConsumed: () -> Unit = {},
    /** The work whose money was asked for elsewhere: its form opens, once (D338, D345). */
    askFor: PaymentPrefill? = null,
    onAsked: () -> Unit = {},
    /** The list of this customer's work opens over the texts, once (D366). */
    showsWork: Boolean = false,
    onWorkShown: () -> Unit = {},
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
    val controller = remember(companyId, conversationId) {
        ThreadController(
            repo = repo,
            meRepo = graph.meRepo,
            appContext = context.applicationContext,
            cache = graph.storeCache,
            companyId = companyId,
            conversationId = conversationId,
            meUserId = me.user_id,
            scope = graph.appScope,
            outboxCoordinator = graph.outbox,
            textQuestion = graph.textQuestion,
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
        graph.textQuestion.answered.collect { controller.refreshAnswered() }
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

    // "Photos and files" replaces the thread in place (state-based navigation,
    // like the thread itself) — back returns to the conversation.
    var galleryOpen by remember(conversationId) { mutableStateOf(false) }
    // What is open over the texts, the way back last. Kept here, so coming back
    // from the photos lands where they were opened.
    var panels by rememberSaveable(conversationId) { mutableStateOf(emptyList<ThreadPanel>()) }
    LaunchedEffect(showsWork) {
        if (!showsWork) return@LaunchedEffect
        if (panels.lastOrNull() != ThreadPanel.WORK) panels = panels + ThreadPanel.WORK
        onWorkShown()
    }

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
                        galleryScope = GalleryScope.conversation(conversationId),
                        contactName = controller.conversation?.let { detail ->
                            detail.contact.name ?: formatPhone(detail.contact.phone_e164)
                        }.orEmpty(),
                        onBack = { galleryOpen = false },
                        onNotice = { scope.launch { snackbar.showSnackbar(it) } },
                    )
                } else {
                    FileHoldHost(repo, companyId, me) {
                        val holds = LocalFileHolds.current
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
                            askFor = askFor,
                            onAsked = onAsked,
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
                                        if (cause.isFileOnHold) {
                                            holds.setAndExplain(attachment)
                                        } else {
                                            snackbar.showSnackbar(cause.userMessage(readerLocale))
                                        }
                                    }
                                }
                            },
                            onNotice = { scope.launch { snackbar.showSnackbar(it) } },
                            onOpenGallery = { galleryOpen = true },
                            panels = panels,
                            onPanels = { panels = it },
                            onOpenCall = onOpenCall,
                            onOpenConversation = onOpenConversation,
                            onOpenTask = onOpenTask,
                        )
                    }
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

/** What can cover the texts (D245): what the line under the name stands for, and the list of what happened. */
private enum class ThreadPanel { WORK, HISTORY }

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
    /** The one on screen last; empty while the texts are. */
    panels: List<ThreadPanel>,
    onPanels: (List<ThreadPanel>) -> Unit,
    onOpenCall: ((sessionId: String) -> Unit)?,
    onOpenConversation: ((conversationId: String) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenSettings: (SettingsSection) -> Unit,
    onOpenContact: ((contactId: String) -> Unit)?,
    highlightMessageId: String? = null,
    findQuery: String? = null,
    incomingShare: IncomingShare? = null,
    onShareConsumed: () -> Unit = {},
    /** The work whose money was asked for elsewhere: its form opens, once (D338, D345). */
    askFor: PaymentPrefill? = null,
    onAsked: () -> Unit = {},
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
    /** Words for the customer, in the box to read before they go. */
    fun writeToThem(text: String) {
        if (composer.text.isNotBlank() || composer.photos.isNotEmpty() || composer.files.isNotEmpty()) {
            onNotice(finishDraftCopy)
            return
        }
        composer.mode = ComposerMode.Text
        composer.onTextChange(text)
    }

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
    var namingContact by remember(controller) { mutableStateOf(false) }
    var tagSheetOpen by remember(controller) { mutableStateOf(false) }

    fun authorOf(message: Message): String = when (message.direction) {
        // #725: an automated text names its automation, never the owner it was
        // sent in the name of.
        MessageDirection.OUTBOUND -> messageSenderLabel(message, names, locale) ?: teammateName
        MessageDirection.NOTE -> message.sent_by_user_id?.let { names[it] } ?: teammateName
        else -> contactName
    }

    val listState = rememberLazyListState()
    // Only the last text says whether it arrived, and only when it is ours.
    val arrivalOf = controller.messages.firstOrNull { it.direction != MessageDirection.NOTE }
        ?.takeIf { it.direction == MessageDirection.OUTBOUND }?.id
    val zone = remember { ZoneId.systemDefault() }
    val (visibleMessages, reactions) = remember(controller.messages) { foldTapbacks(controller.messages) }
    val saysOthers = remember(visibleMessages) { lastToSameOthers(visibleMessages) }
    val timeline = remember(
        controller.messages,
        controller.events,
        controller.pendingSends,
        controller.allMessagesLoaded,
        controller.awayFromNewest,
        locale,
    ) {
        buildTimeline(
            messages = visibleMessages,
            events = controller.events,
            pending = controller.pendingSends,
            allMessagesLoaded = controller.allMessagesLoaded,
            zone = zone,
            today = LocalDate.now(zone),
            locale = locale,
            awayFromNewest = controller.awayFromNewest,
        )
    }

    // They come after the newest text, so a window that stops short of it has none.
    // One that is being asked about waits here once that is over.
    val askedNow = graph.textQuestion.offers.map { it.id }
    val waiting = if (controller.awayFromNewest) emptyList() else controller.scheduled.filterNot { it.id in askedNow }
    LaunchedEffect(waiting.map { it.id }) {
        // The list holds on to the row it was at, which would leave a new one below the edge.
        if (waiting.isNotEmpty() && listState.firstVisibleItemIndex <= 1) listState.scrollToItem(0)
    }

    // A call or voicemail newer than the last text arrives after it, and the list holds on
    // to the row it was at. Somebody at the newest row stays there.
    var newestShown by remember(controller) { mutableStateOf<String?>(null) }
    LaunchedEffect(timeline.firstOrNull()?.key) {
        val added = timeline.indexOfFirst { it.key == newestShown }
        newestShown = timeline.firstOrNull()?.key
        if (added > 0 && !controller.awayFromNewest && listState.firstVisibleItemIndex <= added) listState.scrollToItem(0)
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

    // What you put off comes into view the same way, and is read out: no notice repeats it.
    LaunchedEffect(controller.justScheduled) {
        val row = controller.justScheduled ?: return@LaunchedEffect
        controller.jumpToLatest()
        listState.animateScrollToItem(0)
        @Suppress("DEPRECATION")
        announceView.announceForAccessibility(scheduledWords(row, locale))
        controller.justScheduled = null
    }

    // Any OTHER new row (teammate message, note, task line): stick to bottom
    // when already there, otherwise surface the "New message" pill instead of
    // silently growing the list below the fold (founder: needs a subtle
    // scroll-to-bottom action when something arrives while scrolled up).
    LaunchedEffect(controller.newestMessageId) {
        if (controller.newestMessageId == null) return@LaunchedEffect
        // Paging down an anchored window changes the first row too.
        if (controller.awayFromNewest) return@LaunchedEffect
        val ours = controller.messages.firstOrNull()?.sent_by_user_id == me.user_id
        if (ours || listState.firstVisibleItemIndex <= 1) {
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
    // One that was sent again isn't drawn, so what points at it lands on the one that is.
    fun drawn(messageId: String) = resentTexts(controller.messages)[messageId] ?: messageId
    var findOpen by remember(controller) { mutableStateOf(!findQuery.isNullOrBlank()) }
    var findTarget by remember(controller) { mutableStateOf<String?>(null) }
    LaunchedEffect(findTarget) {
        val target = findTarget ?: return@LaunchedEffect
        if (controller.ensureMessageLoaded(target)) {
            jumpToMessageId = drawn(target)
            flashMessageId = drawn(target)
        }
        findTarget = null
    }
    LaunchedEffect(highlightMessageId, timeline.size) {
        val target = drawn(highlightMessageId ?: return@LaunchedEffect)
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
            listState.animateScrollToItem(if (waiting.isEmpty()) index else index + 1)
            jumpToMessageId = null
        }
    }

    var actionsFor by remember { mutableStateOf<Message?>(null) }
    // #691: a sent text is the one message whose delete needs a sentence first.
    var deletingMessage by remember { mutableStateOf<Message?>(null) }
    var editingNote by remember { mutableStateOf<Message?>(null) }
    val canDelete = canDeleteRecords(role)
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
    val preparingVideo = t("thread.videoPreparing")
    val filePicker = rememberAttachmentPicker(
        mimeTypes = arrayOf("*/*"),
        onCameraError = { onNotice(photoReadFailed) },
        forNote = true,
        onPick = { uris ->
            addingFilesTo?.let { noteId ->
                graph.appScope.launch(Dispatchers.Main.immediate) {
                    val (ready, problems) = prepareNoteFiles(context, uris, locale, { if (it) onNotice(preparingVideo) })
                    val alreadyOnNote = controller.messages.find { it.id == noteId }?.attachments?.size ?: 0
                    val staged = stageNoteFiles(context, ready, alreadyOnNote, locale)
                    (problems + staged.problems).forEach(onNotice)
                    controller.addFiles(noteId, staged.files)
                }
            }
        },
    )
    // D223: an accepted quote leads to its booking and to being paid.
    var bookingTask by remember(controller.conversationId) { mutableStateOf<String?>(null) }
    bookingTask?.let { taskId ->
        BookTaskSheet(
            graph = graph,
            companyId = companyId,
            taskId = taskId,
            timezone = controller.company?.timezone,
            onClose = { bookingTask = null },
            onOpenTask = { onOpenTask?.invoke(it) },
            onChanged = controller::workChanged,
            onOffered = controller::offered,
        )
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
    fun open(panel: ThreadPanel) {
        if (panels.lastOrNull() != panel) onPanels(panels + panel)
    }
    /** To a message, from what covers them: it gives way to it. */
    fun jumpTo(messageId: String) {
        onPanels(emptyList())
        findTarget = messageId
    }
    val money = rememberThreadMoney(
        graph = graph,
        controller = controller,
        canAct = !viewerReadOnly,
        onBook = { bookingTask = it },
        onNotice = onNotice,
        onOpenForm = { open(ThreadPanel.WORK) },
        onWrite = if (canContactPhone && banner == null) ({
            onPanels(emptyList())
            writeToThem(it)
        }) else null,
        askFor = askFor,
        onAsked = onAsked,
    )
    var isLate by remember { mutableStateOf(false) }
    if (isLate) RunLateSheet(graph, companyId, me.user_id, { names[it] }, onDismiss = { isLate = false }, onChanged = controller::workChanged)
    val work = rememberThreadWork(
        graph = graph,
        controller = controller,
        money = money,
        meUserId = me.user_id,
        names = names,
        canWrite = canWrite,
        canText = canContactPhone && banner == null,
        onText = { controller.sendText(it, emptyList()) },
        onBookTask = { bookingTask = it },
        onLate = { isLate = true },
        onShowNote = ::jumpTo,
    )
    val workTasks = work.tasks.associateBy { it.task.id }
    val gallery = rememberGallery(repo, graph.storeCache, companyId, GalleryScope.conversation(controller.conversationId), refreshKey = 0)
    val hasFiles = (gallery as? LoadState.Ready)?.value?.items?.isNotEmpty() == true
    val focus = LocalFocusManager.current
    val panel = panels.lastOrNull()
    LaunchedEffect(panel) { if (panel != null) focus.clearFocus() }
    BackHandler(enabled = panel != null) { onPanels(panels.dropLast(1)) }
    var newTaskOpen by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        ThreadHeader(
            controller = controller,
            contactName = contactName,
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
            onBack = { if (panel == null) onBack() else onPanels(panels.dropLast(1)) },
            onLeave = onBack,
            calling = placingCall,
            onCall = callOrAskForMic.takeIf { canContactPhone && controller.threadOptedOut != true },
            nameOpened = panel == ThreadPanel.WORK,
            onOpenCustomer = {
                if (panel == ThreadPanel.WORK) onPanels(panels.dropLast(1)) else open(ThreadPanel.WORK)
            },
            onAddName = {
                namingContact = true
                contactPanelOpen = true
            },
            onFind = {
                onPanels(emptyList())
                findOpen = true
            },
        )
        if (panel == null) WorkBar(work.lead, onOpen = { open(ThreadPanel.WORK) })
        Box(Modifier.weight(1f)) {
            // What a panel covers stays as it was: the place in the talk and a half-typed text.
            Column(
                Modifier
                    .fillMaxSize()
                    .background(talkColor())
                    .then(if (panel == null) Modifier else Modifier.clearAndSetSemantics {}),
            ) {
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
                // messages it is about. Below spam and the pins deliberately: each of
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
                    if (timeline.isEmpty() && waiting.isEmpty()) {
                        EmptyState(
                            title = t("thread.noMessages"),
                            icon = Icons.Outlined.ChatBubbleOutline,
                        )
                    } else {
                        LazyColumn(
                            state = listState,
                            reverseLayout = true,
                            contentPadding = PaddingValues(vertical = 12.dp),
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            // #233: what is about to be said, at the end of what was.
                            if (waiting.isNotEmpty()) {
                                item(key = "waiting-texts") {
                                    ScheduledStrip(
                                        rows = waiting,
                                        clock = detail.destination_clock,
                                        onSend = controller::sendOffered,
                                        onUpdate = controller::updateScheduled,
                                        onCancel = { controller.cancelScheduled(it) },
                                    )
                                }
                            }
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
                                                authorName = authorOf(if (item.named) message.copy(automation = null) else message),
                                                // #101: the first question about a text of ours is
                                                // who already answered, asked once for each run.
                                                namesSender = item.opensRun && message.direction == MessageDirection.OUTBOUND &&
                                                    (message.automated || message.sent_by_user_id != me.user_id),
                                                ownNote = !controller.members.hasTeammates && message.sent_by_user_id == me.user_id,
                                                showsArrival = message.id == arrivalOf,
                                                showsOthers = message.id in saysOthers,
                                                canReply = allowFailureActions,
                                                onOpenContact = onOpenContact,
                                                task = workTasks[taskOf(message)?.id],
                                                pressed = actionsFor?.id == message.id,
                                                // The hold performs its own haptic; a second would double it.
                                                onPress = { actionsFor = message },
                                                onRetry = { controller.retrySend(message.id) },
                                                onSendAgain = if (allowFailureActions) ({ writeToThem(message.body) }) else null,
                                                onCall = if (allowFailureActions) callOrAskForMic else null,
                                                mintAttachmentUrl = { id ->
                                                    repo.attachmentUrl(companyId, id).url
                                                },
                                                mintOriginalAttachmentUrl = { id ->
                                                    repo.attachmentUrl(companyId, id, "original").url
                                                },
                                                onOpenAttachment = onOpenAttachment,
                                                onDeleteFile = { deletingFile = it },
                                                canDeleteFile = { canDeleteFile(role, me.user_id, it.uploaded_by_user_id) },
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
                                            onDeleteNote = { controller.discardQueued(item.pending.localId) },
                                        )

                                        is TimelineItem.EventItem -> CallLine(
                                            graph = graph,
                                            companyId = companyId,
                                            event = item.event,
                                            time = item.time,
                                            names = names,
                                            contactName = contactName,
                                            onOpenCall = onOpenCall,
                                            onOpenTask = onOpenTask,
                                        )

                                        is TimelineItem.TimeHeading -> TimeHeadingLine(item.label)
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

                val teammates = remember(controller.members, teammateName) {
                    memberNames(controller.members.filter { it.deactivated_at == null }, teammateName)
                }
                val viewers = viewersOf(
                    entries = teammateEntries(
                        presenceEntries(
                            presenceByTopic["realtime:company:$companyId:number:$numberId:presence"]
                                ?: emptyMap(),
                        ),
                        teammates,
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
                                    if (viewers.any { it.typing }) accentMark()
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

                ThreadActionCards {
                    // #244: right above the message box, because this is the only thing on
                    // the screen with a clock running on it — somebody is waiting for a
                    // callback, and if nobody claims it the alert widens to the whole crew.
                    AlertBanner(
                        alert = detail.open_alert,
                        viewerId = me.user_id,
                        onClaim = { controller.acknowledgeAlert(it) },
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                }

                // #716: Lou's catch-up offer, one line beside the input. Answering it
                // (pressing it or putting it away) hides it until somebody else sends something newer.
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
                var raisingCap by remember { mutableStateOf(false) }
                var reporting by remember { mutableStateOf<String?>(null) }
                val runFix: (BannerFix) -> Unit = { chosen ->
                    when (chosen) {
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

                reporting?.let { kind ->
                    SupportMessageSheet(
                        graph = graph,
                        companyId = companyId,
                        title = t("thread.reportThis"),
                        about = kind,
                        showMessage = onNotice,
                        onDismiss = { reporting = null },
                    )
                }

                ThreadComposer(
                    state = composer,
                    references = references,
                    noteOnly = detail.viewer_level == "note",
                    readOnly = viewerReadOnly,
                    hasTeammates = controller.members.hasTeammates,
                    onNewQuote = money.newQuote,
                    onAskForPayment = money.askForPayment,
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
                    onReportBanner = { reporting = bannerKind(it) },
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
                        { body, media, sendAtIso, confirmed ->
                            controller.scheduleSend(body, sendAtIso, confirmed, media)
                        }
                    } else {
                        null
                    },
                )
            }
            if (panel != null) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
                    // Each opens at its top, and the one behind it keeps its place.
                    Column(Modifier.verticalScroll(key(panel) { rememberScrollState() }).padding(bottom = 24.dp)) {
                        when (panel) {
                            ThreadPanel.WORK -> WorkPanel(
                                who = whoLines(detail, controller.contact),
                                tags = detail.tags,
                                memo = (controller.contact?.notes ?: detail.contact.notes)?.trim()?.ifEmpty { null },
                                work = work,
                                money = money,
                                names = names,
                                canWrite = canWrite,
                                hasFiles = hasFiles,
                                onRetryTasks = controller::retryTasks,
                                onTaskDone = controller::toggleTaskDone,
                                onNewTask = { newTaskOpen = true },
                                onOpenTask = onOpenTask,
                                onOpenGallery = onOpenGallery,
                                onOpenHistory = { open(ThreadPanel.HISTORY) },
                                onOpenDetails = {
                                    namingContact = false
                                    contactPanelOpen = true
                                },
                            )

                            ThreadPanel.HISTORY -> ThreadHistory(
                                controller = controller,
                                names = names,
                                contactName = contactName,
                                tasks = work.tasks,
                                onOpenTask = onOpenTask,
                                onOpenMessage = ::jumpTo,
                            )
                        }
                    }
                }
            }
        }
    }

    if (newTaskOpen) {
        NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = NewTaskStart(customer = NewTaskCustomer(contactName, conversationId = detail.id)),
            onDismiss = { newTaskOpen = false },
            onOpenTask = onOpenTask,
            onCreated = { controller.retryTasks() },
        )
    }

    actionsFor?.let { message ->
        MessageActionsSheet(
            message = message,
            authorName = authorOf(message),
            theirZone = detail.destination_clock?.takeIf { it.source != "company" }?.timezone
                ?.let(::zoneOf),
            showsOthers = message.id in saysOthers,
            viewer = RecordViewer(canWrite = canWrite, canDelete = canDelete),
            meUserId = me.user_id,
            onToggleDone = { controller.toggleDone(message) },
            onTogglePin = { controller.togglePin(message) },
            onRetry = { controller.retrySend(message.id) },
            onMakeTask = {
                actionsFor = null
                makeTaskFor = message
            },
            onOpenTask = {
                actionsFor = null
                taskOf(message)?.let { onOpenTask?.invoke(it.id) }
            },
            onEdit = {
                actionsFor = null
                editingNote = message
            },
            onAddFiles = {
                actionsFor = null
                if (message.attachments.size >= MAX_NOTE_FILES) {
                    onNotice(noteIsFull)
                } else {
                    addingFilesTo = message.id
                    pickingFiles = true
                }
            },
            onCopied = { onNotice(copiedCopy) },
            onDelete = {
                actionsFor = null
                // Your own note goes at once, with Undo.
                if (isOwnNote(message, me.user_id)) {
                    controller.deleteMessage(message, offerTrash = canDelete)
                } else {
                    deletingMessage = message
                }
            },
            onDismiss = { actionsFor = null },
        )
    }
    editingNote?.let { note ->
        EditNoteSheet(
            note = note,
            save = { controller.saveNote(note, it) },
            onDismiss = { editingNote = null },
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
            controller = controller,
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
            onManageTags = {
                contactPanelOpen = false
                tagSheetOpen = true
            },
            onDismiss = { contactPanelOpen = false },
            canAddLeadSource = canAddLeadSource(role),
            namesFirst = namingContact,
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
            body = t("thread.deleteQueuedBody") + "\n\n" + t("trash.quoted", "text" to pending.body),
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
internal fun RemoveOptOutDialog(controller: ThreadController, onDismiss: () -> Unit) {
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
internal fun AssigneePickerSheet(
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
            members.workers(listOf(selectedUserId)).forEach { member ->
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

