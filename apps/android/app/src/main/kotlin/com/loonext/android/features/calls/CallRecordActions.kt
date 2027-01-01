package com.loonext.android.features.calls

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BlockedSender
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.contacts.CreateContactSheet
import com.loonext.android.features.settings.TrashSource
import com.loonext.android.features.settings.TrashSourceDialog
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.newTaskFromCall
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.CallActionId
import com.loonext.android.ui.common.CallActionsInput
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.callActions
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Where a call's actions lead, for the screen that draws them. */
@Stable
internal class CallRecordRoutes(
    val openConversation: (String) -> Unit,
    val composeTo: (phone: String) -> Unit,
    val openContact: (String) -> Unit,
    /** Null on the call's own page. */
    val openCall: ((sessionId: String) -> Unit)?,
    val delete: (call: Call, voicemail: Boolean, includeTasks: Boolean) -> Unit,
    val say: (String) -> Unit,
    /** The caller was just saved, so this call now has a contact. */
    val onContactAdded: () -> Unit = {},
)

/** What can be done about a call. The log's rows and the call's own page share it, so they can't differ. */
@Stable
internal class CallRecordActions(
    private val role: String?,
    private val currentRoutes: () -> CallRecordRoutes,
    private val ring: (Call) -> Unit,
    private val unblock: (BlockedSender) -> Unit,
) {
    private val routes get() = currentRoutes()
    var blocked by mutableStateOf<List<BlockedSender>>(emptyList())
    var asking by mutableStateOf<Pair<String, Call>?>(null)

    private fun blockOf(call: Call): BlockedSender? = blocked.firstOrNull { it.phone_e164 == call.caller_e164 }

    fun isBlocked(call: Call): Boolean = blockOf(call) != null

    fun of(call: Call): List<RecordAction> = callActions(
        CallActionsInput(
            hasConversation = call.conversation_id != null,
            hasContact = call.contact_id != null,
            callerE164 = call.caller_e164,
            hasVoicemail = (call.voicemail_seconds ?: 0) > 0,
            canDelete = canDeleteRecords(role),
            canBlock = MemberRole.has(role, Capability.CONVERSATIONS_NOTE),
            blocked = isBlocked(call),
            canMakeTask = call.outcome == CallOutcome.ANSWERED && call.conversation_id != null,
            canOpenDetails = routes.openCall != null,
            allowedActions = call.allowed_actions,
            isOutbound = call.direction == "outbound",
        ),
    )

    fun perform(actionId: String, call: Call) {
        val number = call.caller_e164?.takeIf { it.isNotBlank() }
        when (actionId) {
            CallActionId.CALL_BACK -> ring(call)
            // #734: the conversation, or a new text to the number.
            CallActionId.TEXT -> call.conversation_id?.let(routes.openConversation) ?: number?.let(routes.composeTo)
            CallActionId.CONTACT -> call.contact_id?.let(routes.openContact)
            CallActionId.DETAILS -> routes.openCall?.invoke(call.call_session_id)
            CallActionId.UNBLOCK -> blockOf(call)?.let(unblock)
            CallActionId.DELETE_VOICEMAIL -> routes.delete(call, true, false)
            CallActionId.ADD_CONTACT, CallActionId.TASK, CallActionId.BLOCK, CallActionId.DELETE_CALL ->
                asking = actionId to call
        }
    }

    fun delete(call: Call, includeTasks: Boolean) = routes.delete(call, false, includeTasks)

    fun say(text: String) = routes.say(text)

    fun contactAdded() = routes.onContactAdded()
}

@Composable
internal fun rememberCallRecordActions(
    graph: AppGraph,
    companyId: String,
    me: Me,
    routes: CallRecordRoutes,
): CallRecordActions {
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    val scope = rememberCoroutineScope()
    val saves = rememberSaves(graph)
    val softphone = remember(graph) { SoftphoneManager.get(context, graph.api) }
    val messaging = remember(graph) { MessagingRepository(graph.api) }
    val currentRoutes by rememberUpdatedState(routes)
    var waitingForMic by remember { mutableStateOf<Call?>(null) }

    fun place(call: Call) {
        softphone.start(companyId, me.display_name)
        scope.launch {
            try {
                softphone.placeCall(
                    displayName = callerDisplayName(call, locale),
                    conversationId = call.conversation_id,
                    contactId = call.contact_id.takeIf { call.conversation_id == null },
                    to = call.caller_e164.takeIf { call.conversation_id == null && call.contact_id == null },
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                currentRoutes.say(cause.userMessage(locale))
            }
        }
    }
    val mic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val call = waitingForMic
        waitingForMic = null
        if (granted) call?.let(::place) else currentRoutes.say(AppStrings.translate(locale, "contactsTasks.micNeeded"))
    }
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    lateinit var actions: CallRecordActions
    actions = remember(companyId, role, locale) {
        CallRecordActions(
            role = role,
            currentRoutes = { currentRoutes },
            ring = { call ->
                if (softphone.hasMicPermission()) {
                    place(call)
                } else {
                    waitingForMic = call
                    mic.launch(Manifest.permission.RECORD_AUDIO)
                }
            },
            unblock = { sender ->
                saves.launch {
                    try {
                        messaging.unblockSender(companyId, sender.id)
                        actions.blocked = actions.blocked - sender
                        saves.say(AppStrings.translate(locale, "thread.numberUnblocked"), currentRoutes.say)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), currentRoutes.say)
                    }
                }
            },
        )
    }
    // Quiet on failure: the action then reads "Block number", and blocking twice is harmless.
    LaunchedEffect(actions) {
        runCatching { messaging.blockedSenders(companyId) }.onSuccess { actions.blocked = it }
    }
    return actions
}

/** The sheets and questions a call's actions open. */
@Composable
internal fun CallRecordDialogs(graph: AppGraph, companyId: String, actions: CallRecordActions) {
    val (actionId, call) = actions.asking ?: return
    val locale = LocalAppLocale.current
    val saves = rememberSaves(graph)
    val haptics = rememberHaptics()
    val close = { actions.asking = null }
    when (actionId) {
        CallActionId.ADD_CONTACT -> CreateContactSheet(
            mutations = remember(graph) { ContactMutations(graph.api, BuildConfig.API_URL) },
            companyId = companyId,
            onCreated = {
                close()
                actions.contactAdded()
            },
            onDismiss = close,
            prefillPhone = call.caller_e164.orEmpty(),
        )
        CallActionId.TASK -> NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = remember(call) {
                newTaskFromCall(
                    callerName = callerDisplayName(call, locale),
                    conversationId = call.conversation_id.orEmpty(),
                    callId = call.id,
                    sessionId = null,
                    voicemail = null,
                    locale = locale,
                )
            },
            onDismiss = close,
        )
        CallActionId.BLOCK -> ConfirmDialog(
            title = t("thread.blockTitle"),
            body = t("thread.blockBody"),
            confirmLabel = t("thread.blockConfirm"),
            onConfirm = {
                haptics.reject()
                saves.launch {
                    try {
                        val sender = MessagingRepository(graph.api).blockSender(companyId, call.caller_e164.orEmpty())
                        actions.blocked = actions.blocked + sender
                        saves.say(AppStrings.translate(locale, "thread.numberBlocked"), actions::say)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), actions::say)
                    } finally {
                        close()
                    }
                }
            },
            onDismiss = close,
            destructive = true,
        )
        CallActionId.DELETE_CALL -> TrashSourceDialog(
            repository = remember(graph) { CallsRepository(graph.api).deletion },
            companyId = companyId,
            id = call.id,
            source = TrashSource.CALL,
            onDismiss = close,
            onConfirm = { includeTasks ->
                close()
                actions.delete(call, includeTasks)
            },
        )
    }
}
