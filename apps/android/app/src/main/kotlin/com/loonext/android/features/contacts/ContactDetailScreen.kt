package com.loonext.android.features.contacts

import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.BlockedBadge
import com.loonext.android.ui.common.OptedOutBadge
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RecordHeader
import android.Manifest
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SkeletonList
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material3.MaterialTheme
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MemberRole
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.core.model.BlockedSender
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.payments.moneyCurrency
import com.loonext.android.features.quotes.QuoteCustomerSheet
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.features.thread.AttachmentsGalleryScreen
import com.loonext.android.features.thread.GalleryScope
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.ContactActionId
import com.loonext.android.ui.common.ContactActionsInput
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.visible
import com.loonext.android.ui.common.contactActions
import androidx.compose.material.icons.outlined.MoreHoriz
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.FormSaves
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.MenuArrow
import androidx.compose.ui.text.input.KeyboardType
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.features.tasks.NewTaskCustomer
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.NewTaskStart
import com.loonext.android.features.thread.MoreRow
import com.loonext.android.features.thread.memberNames
import com.loonext.android.features.thread.rememberGallery
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberDebouncedTextSave
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

/** Auto-save lifecycle for one field: idle → saving → saved / failed. */
internal enum class SaveState { Idle, Saving, Saved, Failed }

/**
 * One customer on one page to read: who they are and how to reach them, what is written down,
 * their tasks, then a line for each longer list. Everything that can be changed is behind Edit.
 */
@Composable
internal fun ContactDetailScreen(
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    contactId: String,
    onBack: () -> Unit,
    onMergedContact: ((String) -> Unit)? = null,
    onOpenConversation: ((conversationId: String) -> Unit)?,
    onComposeNew: ((contactId: String) -> Unit)?,
    modifier: Modifier = Modifier,
    /** Null hides their tasks. */
    onOpenTask: ((taskId: String) -> Unit)? = null,
    onOpenCall: ((sessionId: String) -> Unit)? = null,
    callerIdName: String = "",
    /** #695: Unmerge is gated like merge (settings.manage); the line is for everyone. */
    canUnmerge: Boolean = false,
    /** #691: deleting a contact needs records.delete. */
    canDelete: Boolean = false,
    /** Changing a customer and blocking their number both need `conversations.note`. */
    canWrite: Boolean = true,
    role: String? = null,
    /**
     * #228: the workspace's own language, so the inherit option can NAME what
     * it inherits. The shell's value seeds it; see [liveCompanyLocale] below for
     * why this screen does not simply trust it.
     */
    companyLocale: String = MessageLocale.DEFAULT,
    onContactDeleted: () -> Unit = onBack,
    onComposeNumber: ((String, String) -> Unit)? = null,
) {
    BackHandler(onBack = onBack)

    /*
     * #228: re-read the workspace language when this screen opens, rather than
     * trusting the value the shell passed in.
     *
     * The shell hydrates `/v1/me` on a nav-count tick, not on navigation, so an
     * owner who changes the workspace language in Settings and then opens a
     * contact is shown the PREVIOUS language as the inherited one - naming a
     * default the server would no longer resolve. The send is unaffected (that
     * is resolved server-side), but a label that states a fact confidently and
     * wrongly is worse than one that says less.
     *
     * Seeded from the shell so the row paints immediately with a plausible
     * answer, then corrected. A failed read keeps the seed: this is a label,
     * and no label at all is a worse answer than a slightly old one.
     */
    var liveCompanyLocale by remember(companyId) { mutableStateOf(companyLocale) }
    // What a new quote is written in.
    var currency by remember(companyId) { mutableStateOf(BillingCurrency.USD) }
    LaunchedEffect(companyId) {
        runCatching { graph.meRepo.me(companyId) }.onSuccess { me ->
            me.company?.locale?.let { liveCompanyLocale = it }
            currency = moneyCurrency(null, me.company?.country)
            // Without `conversations.send` this is refused, and so is quoting.
            runCatching { PaymentsRepository(graph.api).account(companyId) }
                .onSuccess { currency = moneyCurrency(it, me.company?.country) }
        }
    }

    var members by remember(companyId) { mutableStateOf<List<Member>>(emptyList()) }
    // Newest first. The button at the top opens the first.
    var conversations by remember(contactId) { mutableStateOf<List<ConversationListItem>>(emptyList()) }
    var refreshKey by remember(contactId) { mutableIntStateOf(0) }
    var erasure by remember(contactId) { mutableStateOf<CustomerErasure?>(null) }
    var showErasure by remember(contactId) { mutableStateOf(false) }
    var galleryOpen by rememberSaveable(contactId) { mutableStateOf(false) }
    var editing by rememberSaveable(contactId) { mutableStateOf(false) }
    // Both are the workspace's own, so they are read once. A failed read only leaves them out.
    var customFields by remember(companyId) { mutableStateOf<List<ContactFieldDef>>(emptyList()) }
    var workspaceTags by remember(companyId) { mutableStateOf<List<Tag>>(emptyList()) }
    suspend fun readTags() {
        runCatching { mutations.tags(companyId) }.onSuccess { workspaceTags = it.data }
    }
    LaunchedEffect(companyId) {
        launch { readTags() }
        runCatching { mutations.contactFields(companyId) }.onSuccess { customFields = it.data }
    }
    val pageState = rememberSaveableStateHolder()

    // #176 cache-first: a reopened contact paints instantly from StoreCache
    // while the fetch revalidates silently; the loading state can only ever
    // be the true first in-process open. NOT_FOUND is tracked beside the
    // cache because rememberCacheFirst's Failed carries no error code.
    var notFound by remember(contactId) { mutableStateOf(false) }
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.contact(companyId, contactId),
        refreshKey = refreshKey,
    ) {
        notFound = false
        try {
            val loaded = mutations.detail(companyId, contactId)
            if (loaded.id != contactId) onMergedContact?.invoke(loaded.id)
            loaded
        } catch (cause: Exception) {
            if ((cause as? ApiException)?.code == ApiErrorCode.NOT_FOUND) {
                notFound = true
                // Drop the cached row too. rememberCacheFirst returns Ready(cached)
                // whenever the cache holds a value, so without this the Failed
                // branch below — the only place `notFound` is rendered — was
                // unreachable for any contact that had ever been opened: one
                // deleted on another device kept rendering as though it existed,
                // with every action on it failing.
                graph.storeCache
                    .flowOf<Contact>(CacheKeys.contact(companyId, contactId))
                    .value = null
            }
            throw cause
        }
    }
    LaunchedEffect(contactId) {
        graph.realtime.events.filter { it.changesContact(contactId) }.collect { refreshKey++ }
    }
    LaunchedEffect(contactId) { graph.realtime.reconnected.collect { refreshKey++ } }
    ResyncOnResume(contactId) { refreshKey++ }
    LaunchedEffect(companyId) {
        runCatching { mutations.members(companyId) }.onSuccess { members = it.data }
    }
    val erasureStarted = erasure?.state == "erasing"
    LaunchedEffect(contactId, notFound, erasureStarted) {
        if (!canDelete || (!notFound && !erasureStarted)) return@LaunchedEffect
        do {
            try {
                erasure = mutations.erasure(companyId, contactId)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                if (!erasureStarted) break
            }
            if (erasure?.state != "erasing") break
            delay(10_000)
        } while (true)
    }
    val customer = (state as? LoadState.Ready)?.value
    val phone = customer?.phone_e164
    LaunchedEffect(phone, customer?.merged_from?.id) {
        if (customer == null) return@LaunchedEffect
        runCatching { mutations.conversations(companyId, customer) }.onSuccess { conversations = it }
    }
    if (galleryOpen && customer != null) {
        AttachmentsGalleryScreen(
            repo = remember(graph) { MessagingRepository(graph.api) },
            cache = graph.storeCache,
            companyId = companyId,
            galleryScope = GalleryScope.contact(contactId),
            contactName = customer.name ?: formatPhone(customer.phone_e164),
            onBack = { galleryOpen = false },
            onNotice = { graph.taskNotices.tryEmit(TaskNotice(it)) },
            modifier = modifier,
        )
        return
    }

    if (editing && customer != null) {
        ContactEditScreen(
            appScope = graph.appScope,
            mutations = mutations,
            companyId = companyId,
            contact = customer,
            fields = customFields,
            workspaceTags = workspaceTags,
            companyLocale = liveCompanyLocale,
            consent = customer.consent_source?.let { source ->
                consentLine(source, customer.consent_at, customer.consent_attested_by, memberNames(members)::get, locale = LocalAppLocale.current)
            },
            onSaved = { graph.storeCache.put(CacheKeys.contact(companyId, contactId), it) },
            onNewTag = ::readTags,
            onNotice = { graph.taskNotices.tryEmit(TaskNotice(it)) },
            onDone = { editing = false },
            modifier = modifier,
        )
        return
    }

    // Kept while the gallery or the form is open, so back is the place they left.
    pageState.SaveableStateProvider("contact") {
        Column(modifier.fillMaxSize()) {
            val receipt = erasure?.takeIf { it.state == "erasing" || (notFound && it.state == "erased") }
            if (receipt != null || state !is LoadState.Ready) ContactTopBar(onBack)
            if (receipt != null) {
                CustomerErasureReceipt(receipt)
            } else when (val current = state) {
                is LoadState.Loading -> ContactDetailSkeleton()
                is LoadState.Failed ->
                    if (notFound) {
                        Text(
                            t("contactsTasks.contactGone"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(24.dp),
                        )
                    } else {
                        LoadError(current.message, onRetry = { refreshKey++ })
                    }

                is LoadState.Ready -> ContactDetailBody(
                    graph = graph,
                    mutations = mutations,
                    companyId = companyId,
                    callerIdName = callerIdName,
                    canUnmerge = canUnmerge,
                    canDelete = canDelete,
                    canWrite = canWrite,
                    role = role,
                    currency = currency,
                    contact = current.value,
                    members = members,
                    conversations = conversations,
                    customFields = customFields,
                    onBack = onBack,
                    onEdit = { editing = true },
                    onChanged = { refreshKey++ },
                    onDeleted = onContactDeleted,
                    onErase = { showErasure = true },
                    onOpenConversation = onOpenConversation,
                    onComposeNew = onComposeNew,
                    onComposeNumber = onComposeNumber,
                    onOpenTask = onOpenTask,
                    onOpenCall = onOpenCall,
                    onOpenFiles = { galleryOpen = true },
                )
            }
        }
    }
    if (showErasure) {
        CustomerErasureDialog(mutations, companyId, contactId, onDismiss = { showErasure = false }) {
            erasure = it
            showErasure = false
            graph.storeCache.flowOf<Contact>(CacheKeys.contact(companyId, contactId)).value = null
            refreshKey++
        }
    }
}

/** Back, and what else can be done with this customer. */
@Composable
private fun ContactTopBar(onBack: () -> Unit, menu: @Composable () -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        PaperIconButton(
            icon = Icons.AutoMirrored.Outlined.ArrowBack,
            onClick = onBack,
            contentDescription = t("contactsTasks.backToContacts"),
        )
        menu()
    }
}

@Composable
private fun ContactDetailBody(
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    canWrite: Boolean,
    role: String?,
    callerIdName: String,
    canUnmerge: Boolean,
    canDelete: Boolean,
    currency: BillingCurrency,
    contact: Contact,
    members: List<Member>,
    conversations: List<ConversationListItem>,
    customFields: List<ContactFieldDef>,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onChanged: () -> Unit,
    onDeleted: () -> Unit,
    onErase: () -> Unit,
    onOpenConversation: ((String) -> Unit)?,
    onComposeNew: ((String) -> Unit)?,
    onComposeNumber: ((String, String) -> Unit)?,
    onOpenTask: ((String) -> Unit)?,
    onOpenCall: ((String) -> Unit)?,
    onOpenFiles: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val haptics = rememberHaptics()
    // #228: the permission-result callback below is not composition.
    val locale = LocalAppLocale.current

    var actionError by remember(contact.id) { mutableStateOf<String?>(null) }

    var confirmOptOut by remember(contact.id) { mutableStateOf(false) }
    var confirmBlock by remember(contact.id) { mutableStateOf(false) }
    var exportingHistory by remember(contact.id) { mutableStateOf(false) }

    // #696: is this number on the block list? Quiet on failure: the action
    // then reads as "Block number", and blocking twice is harmless.
    val messaging = remember(graph) { MessagingRepository(graph.api) }
    var blockedSender by remember(contact.id) { mutableStateOf<BlockedSender?>(null) }
    var blockedSenderRevision by remember(contact.id) { mutableIntStateOf(0) }
    fun applyBlockChange(sender: BlockedSender?) {
        blockedSenderRevision++
        blockedSender = sender
    }
    LaunchedEffect(companyId, contact.phone_e164) {
        val revision = blockedSenderRevision
        runCatching { messaging.blockedSenders(companyId) }
            .onSuccess { rows ->
                if (revision == blockedSenderRevision) {
                    blockedSender = rows.firstOrNull { it.phone_e164 == contact.phone_e164 }
                }
            }
    }
    var confirmDelete by remember(contact.id) { mutableStateOf(false) }
    var working by remember(contact.id) { mutableStateOf(false) }
    val gallery = rememberGallery(messaging, graph.storeCache, companyId, GalleryScope.contact(contact.id), refreshKey = contact.merged_from?.id.hashCode())

    val softphone = remember(graph) { SoftphoneManager.get(context, graph.api) }
    var placingCall by remember(contact.id) { mutableStateOf(false) }
    var pendingCallNumber by remember(contact.id) { mutableStateOf<String?>(null) }
    fun placeCall(number: String? = null) {
        if (placingCall) return
        placingCall = true
        actionError = null
        softphone.start(companyId, callerIdName)
        scope.launch {
            try {
                softphone.placeCall(
                    displayName = contact.name?.ifBlank { null }
                        ?: formatPhone(number ?: contact.phone_e164),
                    contactId = contact.id,
                    contactPhoneE164 = number,
                )
            } catch (cause: Exception) {
                actionError = cause.userMessage(locale)
            } finally {
                placingCall = false
            }
        }
    }
    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val number = pendingCallNumber
        pendingCallNumber = null
        if (granted) {
            placeCall(number)
        } else {
            actionError = AppStrings.translate(locale, "contactsTasks.micNeeded")
        }
    }

    val saves = rememberSaves(graph)
    fun runAction(action: suspend () -> Unit) {
        working = true
        actionError = null
        saves.launch {
            try {
                action()
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { actionError = it }
            } finally {
                working = false
            }
        }
    }

    val conversation = conversations.firstOrNull()
    val displayName = contact.name?.ifBlank { null } ?: formatPhone(contact.phone_e164)

    // #712: the contact's one action list, in the header's more button.
    var contactMenuOpen by remember(contact.id) { mutableStateOf(false) }
    val contactMenuActions = contactActions(
        ContactActionsInput(
            canOpen = false,
            optedOut = contact.opted_out,
            carrierEnforced = isCarrierEnforcedOptOut(contact.opt_out_source),
            blocked = blockedSender != null,
            canWrite = canWrite,
            canDelete = canDelete,
            canExport = MemberRole.has(role, Capability.CONTACTS_BULK),
            canOptIn = contact.can_opt_in != false,
        ),
    )
    // Only somebody who may text and call customers, and only one who can be.
    val mayReach = MemberRole.has(role, Capability.CONVERSATIONS_SEND)
    val canReach = mayReach && !contact.opted_out
    fun startCall(number: String? = null) {
        if (softphone.hasMicPermission()) {
            placeCall(number)
        } else {
            pendingCallNumber = number
            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    fun runContactAction(actionId: String) {
        when (actionId) {
            ContactActionId.EXPORT -> exportingHistory = true
            ContactActionId.BLOCK -> confirmBlock = true
            ContactActionId.UNBLOCK -> blockedSender?.let { blocked ->
                runAction {
                    messaging.unblockSender(companyId, blocked.id)
                    applyBlockChange(null)
                }
            }
            ContactActionId.OPT_OUT -> confirmOptOut = true
            ContactActionId.OPT_IN -> runAction {
                mutations.revokeOptOut(companyId, contact.id)
                onChanged()
            }
            ContactActionId.DELETE -> confirmDelete = true
            ContactActionId.ERASE -> onErase()
        }
    }

    ContactTopBar(onBack) {
        if (contactMenuActions.visible().isNotEmpty()) Box {
            PaperIconButton(
                onClick = { contactMenuOpen = true },
                contentDescription = t("recordMenu.moreActionsFor", "name" to displayName),
                icon = Icons.Outlined.MoreHoriz,
            )
            RecordMenu(
                expanded = contactMenuOpen,
                onDismiss = { contactMenuOpen = false },
                actions = contactMenuActions,
                onSelect = { actionId, _ -> runContactAction(actionId) },
            )
        }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        var newTaskOpen by remember { mutableStateOf(false) }
        var tasksMade by remember { mutableIntStateOf(0) }
        var quoteOpen by remember { mutableStateOf(false) }
        // Without a name, the number is what they are called, and it is said once.
        val isNamed = !contact.name.isNullOrBlank()
        RecordHeader(
            modifier = Modifier.padding(horizontal = CONTACT_SIDE).padding(top = 4.dp),
            title = {
                CopyablePhoneNumber(
                    contact.phone_e164.takeUnless { isNamed },
                    Modifier.asHeading(),
                    label = displayName,
                    style = MaterialTheme.typography.headlineMedium.copy(fontSize = 24.sp),
                    color = MaterialTheme.colorScheme.onBackground,
                )
            },
            meta = {
                val clock = theirClock(contact, locale)
                if (isNamed || clock != null) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                        if (isNamed) {
                            CopyablePhoneNumber(
                                contact.phone_e164,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (clock != null) {
                            Text(clock, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if (blockedSender != null || contact.opted_out) {
                    Row(
                        Modifier.padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (blockedSender != null) BlockedBadge()
                        if (contact.opted_out) OptedOutBadge()
                    }
                }
            },
            // Contextual primary pill (#82) beside Call (#165). The messaging
            // destination hides until the shell wires it — a pill that goes
            // nowhere would be a lie; Call needs no shell wiring.
            actions = {
                if (conversation != null && onOpenConversation != null) {
                    ActionPill(
                        label = t("contactsTasks.openConversation"),
                        container = MaterialTheme.colorScheme.primary,
                        content = MaterialTheme.colorScheme.onPrimary,
                        onClick = {
                            haptics.tap()
                            onOpenConversation(conversation.id)
                        },
                    )
                } else if (conversation == null && onComposeNew != null && canReach) {
                    ActionPill(
                        label = t("contactsTasks.textAction"),
                        container = MaterialTheme.colorScheme.primary,
                        content = MaterialTheme.colorScheme.onPrimary,
                        onClick = {
                            haptics.tap()
                            onComposeNew(contact.id)
                        },
                    )
                }
                if (canReach) {
                    ActionPill(
                        label = if (placingCall) {
                            t("contactsTasks.calling")
                        } else {
                            t("contactsTasks.call")
                        },
                        container = MaterialTheme.colorScheme.surface,
                        content = MaterialTheme.colorScheme.onSurface,
                        enabled = !placingCall,
                        onClick = {
                            haptics.tap()
                            startCall()
                        },
                    )
                }
                val canQuote = onOpenConversation != null && canReach
                var newMenuOpen by remember { mutableStateOf(false) }
                if (canWrite) Box {
                    ActionPill(
                        label = t(if (canQuote) "contactsTasks.new" else "thread.newTask"),
                        container = MaterialTheme.colorScheme.surface,
                        content = MaterialTheme.colorScheme.onSurface,
                        onClick = {
                            haptics.tap()
                            if (canQuote) newMenuOpen = true else newTaskOpen = true
                        },
                        opensMenu = canQuote,
                    )
                    ActionMenu(
                        expanded = newMenuOpen,
                        onDismiss = { newMenuOpen = false },
                        actions = listOf(
                            LineAction(t("thread.newTask")) { newTaskOpen = true },
                            LineAction(t("quotes.newQuote")) { quoteOpen = true },
                        ),
                    )
                }
            },
        )
        if (quoteOpen && onOpenConversation != null) {
            QuoteCustomerSheet(
                graph = graph,
                companyId = companyId,
                contactId = contact.id,
                customerName = displayName,
                currency = currency,
                onSaved = {
                    quoteOpen = false
                    onOpenConversation(it)
                },
                onDismiss = { quoteOpen = false },
            )
        }
        if (newTaskOpen) {
            NewTaskSheet(
                graph = graph,
                companyId = companyId,
                start = NewTaskStart(
                    customer = NewTaskCustomer(
                        name = contact.name?.trim().takeUnless { it.isNullOrEmpty() } ?: formatPhone(contact.phone_e164),
                        contactId = contact.id,
                        phone = contact.phone_e164,
                    ),
                    address = contact.address.orEmpty(),
                ),
                onDismiss = { newTaskOpen = false },
                onCreated = { tasksMade++ },
            )
        }

        if (actionError != null) {
            Text(
                actionError.orEmpty(),
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp),
                color = MaterialTheme.colorScheme.error,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        // Our own record is taken back in the menu. A block their carrier holds can't be.
        if (contact.opted_out && isCarrierEnforcedOptOut(contact.opt_out_source)) {
            Text(
                t("contactsTasks.optedOutByCarrier"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.fillMaxWidth().padding(horizontal = CONTACT_SIDE).padding(top = 12.dp),
            )
        }

        // #695: only when a record was folded into this one.
        contact.merged_from?.let { mergedFrom ->
            MergedFromRow(
                mergedFrom = mergedFrom,
                canUnmerge = canUnmerge,
                onUnmerge = {
                    runAction {
                        mutations.unmerge(companyId, mergedFrom.id)
                        onChanged()
                    }
                },
                modifier = Modifier.padding(horizontal = CONTACT_SIDE),
            )
        }

        val details = contactDetails(contact, customFields, locale)
        Spacer(Modifier.height(8.dp))
        ContactDetailsSection(
            details = details,
            tags = contact.tags,
            onEdit = onEdit.takeIf { canWrite },
            onText = onComposeNumber?.takeIf { mayReach }?.let { compose -> { number -> compose(contact.id, number) } },
            onCall = ::startCall.takeIf { mayReach },
        )
        // Undoing a merge gives part of these lists back to the other customer.
        key(contact.merged_from?.id) {
            if (onOpenTask != null) ContactTasksSection(graph, companyId, contact.id, tasksMade, onOpenTask)

            Spacer(Modifier.height(8.dp))
            if (gallery is LoadState.Failed || !gallery.valueOrNull()?.items.isNullOrEmpty()) {
                MoreRow(t("thread.photosAndFiles"), style = MaterialTheme.typography.titleSmall, side = CONTACT_SIDE, onOpen = onOpenFiles)
            }
            ContactCallsFold(graph, mutations, companyId, contact.id, blocked = blockedSender != null, onOpenCall)
            if (onOpenConversation != null) ContactConversationsFold(conversations, onOpenConversation)
            ContactHistoryFold(graph, companyId, contact.id, memberNames(members)::get, onOpenConversation, onOpenTask)
        }

        Spacer(Modifier.height(24.dp))
    }

    if (confirmOptOut) {
        ConfirmDialog(
            title = t("contactsTasks.optOutTitle"),
            body = t(
                        "contactsTasks.optOutBody",
                        "number" to formatPhone(contact.phone_e164),
                    ),
            confirmLabel = t("contactsTasks.optOut"),
            onConfirm = {
                haptics.reject()
                confirmOptOut = false
                runAction {
                    mutations.optOut(companyId, contact.id)
                    onChanged()
                }
            },
            onDismiss = {
                confirmOptOut = false
            },
            destructive = true,
            confirmEnabled = !working,
        )
    }

    if (exportingHistory) {
        ExportHistoryDialog(
            mutations, companyId, contact.id,
            isOwner = role == MemberRole.OWNER,
            onDismiss = { exportingHistory = false },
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
                runAction {
                    applyBlockChange(messaging.blockSender(companyId, contact.phone_e164))
                }
            },
            onDismiss = {
                confirmBlock = false
            },
            destructive = true,
            confirmEnabled = !working,
        )
    }

    if (confirmDelete) {
        ConfirmDialog(
            title = t("contactsTasks.deleteContactTitle"),
            body = t("contactsTasks.deleteContactBody"),
            confirmLabel = t("common.delete"),
            onConfirm = {
                haptics.reject()
                confirmDelete = false
                runAction {
                    mutations.delete(companyId, contact.id)
                    onDeleted()
                }
            },
            onDismiss = {
                confirmDelete = false
            },
            destructive = true,
            confirmEnabled = !working,
            dismissLabel = t("contactsTasks.keepContact"),
        )
    }
}

@Composable
private fun CustomerErasureDialog(
    mutations: ContactMutations,
    companyId: String,
    contactId: String,
    onDismiss: () -> Unit,
    onStarted: (CustomerErasure) -> Unit,
) {
    var status by remember { mutableStateOf<CustomerErasure?>(null) }
    var confirmation by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val allowed = status?.let { it.state == "ready" && !it.legal_hold } == true
    LaunchedEffect(contactId) {
        try {
            val preview = mutations.erasure(companyId, contactId)
            if (preview.state == "ready") status = preview else onStarted(preview)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }
    ConfirmDialog(
        title = t("contactsTasks.customerErasureAction"),
        body = t("contactsTasks.customerErasureHint"),
        confirmLabel = t("contactsTasks.customerErasureAction"),
        destructive = true,
        pending = working,
        error = error,
        confirmEnabled = allowed && confirmation == "ERASE",
        onDismiss = onDismiss,
        onConfirm = {
            working = true
            error = null
            scope.launch {
                try {
                    onStarted(mutations.erase(companyId, contactId, confirmation))
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    working = false
                }
            }
        },
        extraContent = {
            status?.let { Text(erasureCounts(it.counts), modifier = Modifier.padding(top = 12.dp)) }
            if (status?.legal_hold == true) Text(t("contactsTasks.customerErasureHeld"))
            if (allowed) OutlinedTextField(
                value = confirmation,
                onValueChange = { confirmation = it },
                label = { Text(t("contactsTasks.customerErasureConfirm")) },
                modifier = Modifier.padding(top = 12.dp),
                enabled = !working,
                singleLine = true,
            )
        },
    )
}

@Composable
private fun CustomerErasureReceipt(status: CustomerErasure) {
    Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            t(if (status.state == "erased") "contactsTasks.customerErasureDone" else "contactsTasks.customerErasureInProgress"),
            style = MaterialTheme.typography.titleMedium,
        )
        status.date?.let { Text(TimestampFormat.exact(it, locale = LocalAppLocale.current)) }
        Text(erasureCounts(status.counts))
        Text(t("contactsTasks.customerErasureKept"))
        if (status.state == "erasing" && status.legal_hold) Text(t("contactsTasks.customerErasureHeld"))
    }
}

@Composable
private fun erasureCounts(counts: CustomerErasure.Counts) = t(
    "contactsTasks.customerErasureCounts",
    "conversations" to counts.conversations.toString(),
    "messages" to counts.messages.toString(),
    "calls" to counts.calls.toString(),
    "tasks" to counts.tasks.toString(),
)

/** The page's shape while it is first read. */
@Composable
private fun ContactDetailSkeleton() {
    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(6.dp))
        SkeletonBlock(78.dp, 78.dp, shape = RoundedCornerShape(26.dp))
        Spacer(Modifier.height(12.dp))
        SkeletonBlock(148.dp, 20.dp)
        Spacer(Modifier.height(9.dp))
        SkeletonBlock(110.dp, 12.dp)
        Spacer(Modifier.height(24.dp))
        PaperCard(Modifier.fillMaxWidth()) {
            SkeletonList(rows = 3, avatar = false)
        }
    }
}

/** One of the buttons under the name. Words alone, so all three fit on one line in French. */
@Composable
private fun ActionPill(
    label: String,
    container: androidx.compose.ui.graphics.Color,
    content: androidx.compose.ui.graphics.Color,
    onClick: () -> Unit,
    enabled: Boolean = true,
    opensMenu: Boolean = false,
) {
    val interaction = remember { MutableInteractionSource() }
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = CircleShape,
        color = container,
        contentColor = if (enabled) content else content.copy(alpha = 0.38f),
        interactionSource = interaction,
        modifier = Modifier.pressScale(interaction),
    ) {
        Row(Modifier.padding(horizontal = 13.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            AnimatedContent(targetState = label, label = "pillLabel") { text ->
                Text(
                    text,
                    style = MaterialTheme.typography.labelMedium.copy(
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                    ),
                )
            }
            if (opensMenu) MenuArrow()
        }
    }
}

/**
 * G6 auto-save: writes the field 800ms after the last keystroke (blank
 * clears — an explicit null on the wire) with a quiet status line the web
 * renders identically ('Saving…' / 'Saved' / a calm failure sentence). A new
 * keystroke during a pending save restarts the clock; the newest value wins.
 * Internal: the thread contact panel (#165) reuses the exact same field.
 */
@Composable
internal fun AutosaveField(
    appScope: CoroutineScope,
    fieldKey: String,
    label: String,
    initial: String,
    maxLength: Int,
    placeholder: String,
    singleLine: Boolean,
    /** `was` is the text it was written over. */
    save: suspend (value: String?, was: String) -> Unit,
    /** The form this is part of, so that closing it waits for this field. */
    saves: FormSaves,
    keyboard: KeyboardType = KeyboardType.Text,
    /**
     * #717: no visible border until focus and no floating label, for a field
     * that sits in a record panel's header or sections. The label still names
     * the field to a screen reader.
     */
    quiet: Boolean = false,
    textStyle: androidx.compose.ui.text.TextStyle? = null,
    /** Opened by "Add a name": ready to type, with the keyboard up. */
    startsFocused: Boolean = false,
) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(startsFocused) { if (startsFocused) focus.requestFocus() }
    var value by remember(fieldKey) { mutableStateOf(initial) }
    var state by remember(fieldKey) { mutableStateOf(SaveState.Idle) }

    val autosave = rememberDebouncedTextSave(fieldKey, appScope, initial) { valueToSave, was ->
        state = SaveState.Saving
        try {
            save(valueToSave.ifEmpty { null }, was)
            state = SaveState.Saved
            true
        } catch (_: Exception) {
            state = SaveState.Failed
            false
        }
    }
    val place = remember { BringIntoViewRequester() }
    LaunchedEffect(saves, autosave) { saves.join(label, place::bringIntoView, autosave::finish) }

    Column(Modifier.fillMaxWidth().bringIntoViewRequester(place)) {
        OutlinedTextField(
            value = value,
            onValueChange = {
                value = it.take(maxLength)
                autosave.schedule(value)
            },
            label = if (quiet) null else ({ Text(label) }),
            placeholder = { Text(placeholder) },
            singleLine = singleLine,
            keyboardOptions = KeyboardOptions(keyboardType = keyboard),
            minLines = if (singleLine || quiet) 1 else 3,
            textStyle = textStyle ?: LocalTextStyle.current,
            colors = if (quiet) {
                OutlinedTextFieldDefaults.colors(
                    unfocusedBorderColor = androidx.compose.ui.graphics.Color.Transparent,
                )
            } else {
                OutlinedTextFieldDefaults.colors()
            },
            modifier = Modifier
                .fillMaxWidth()
                .focusRequester(focus)
                .onFocusChanged { if (!it.isFocused) autosave.flush() }
                .semantics { if (quiet) contentDescription = label },
        )
        Text(
            when (state) {
                SaveState.Idle -> ""
                SaveState.Saving -> t("common.saving")
                SaveState.Saved -> t("common.saved")
                SaveState.Failed -> t("contactsTasks.saveFailed")
            },
            style = MaterialTheme.typography.labelSmall,
            color = if (state == SaveState.Failed) MaterialTheme.colorScheme.error
            else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .padding(top = 2.dp)
                // A line of its own also while there is nothing to say, so the page doesn't move.
                .heightIn(min = 16.dp),
        )
    }
}
