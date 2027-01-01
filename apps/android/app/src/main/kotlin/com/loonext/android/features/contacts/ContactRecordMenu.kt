package com.loonext.android.features.contacts

import android.Manifest
import com.loonext.android.ui.common.ConfirmDialog
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.AppGraph
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.core.model.TrashKind
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.ContactActionId
import com.loonext.android.ui.common.ContactActionsInput
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.contactActions
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/**
 * #712: a contact's action menu on the contacts list, from the same `contactActions`
 * list the contact's own screen draws.
 *
 * The list row does not know whether the number is blocked, so Block is not offered
 * here rather than offered on a guess; the contact's own screen has it.
 *
 * Opt out and Delete ask first, with the same sentences that screen uses.
 */
@Composable
internal fun ContactRecordMenu(
    contact: Contact,
    expanded: Boolean,
    onDismiss: () -> Unit,
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    canWrite: Boolean,
    canDelete: Boolean,
    callerIdName: String,
    onText: (phone: String) -> Unit,
    onChanged: () -> Unit,
    onMessage: (String) -> Unit,
    onDeleted: () -> Unit,
    extras: ContactMenuExtras,
) {
    val scope = rememberCoroutineScope()
    val saves = rememberSaves(graph)
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var confirmOptOut by remember(contact.id) { mutableStateOf(false) }
    var confirmDelete by remember(contact.id) { mutableStateOf(false) }

    val softphone = remember(graph) { SoftphoneManager.get(context, graph.api) }
    fun placeCall() {
        softphone.start(companyId, callerIdName)
        scope.launch {
            try {
                softphone.placeCall(
                    displayName = contact.name?.ifBlank { null } ?: formatPhone(contact.phone_e164),
                    contactId = contact.id,
                )
            } catch (cause: Exception) {
                onMessage(cause.userMessage(locale))
            }
        }
    }
    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) placeCall() else onMessage(AppStrings.translate(locale, "contactsTasks.micNeeded"))
    }

    RecordMenu(
        expanded = expanded,
        onDismiss = onDismiss,
        // Pressing the row already opens the contact.
        actions = contactActions(
            ContactActionsInput(
                canOpen = true,
                optedOut = contact.opted_out,
                carrierEnforced = isCarrierEnforcedOptOut(contact.opt_out_source),
                blocked = null,
                canWrite = canWrite,
                canDelete = canDelete,
                canExport = false,
                canOptIn = contact.can_opt_in != false,
            ),
        ).filterNot { it.id == ContactActionId.OPEN } + extras.actions,
        onSelect = { actionId, _ ->
            when (actionId) {
                ContactActionId.TEXT -> onText(contact.phone_e164)
                ContactActionId.CALL ->
                    if (softphone.hasMicPermission()) placeCall()
                    else micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                ContactActionId.OPT_OUT -> confirmOptOut = true
                ContactActionId.OPT_IN -> saves.launch {
                    try {
                        mutations.revokeOptOut(companyId, contact.id)
                        onChanged()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), onMessage)
                    }
                }
                ContactActionId.DELETE -> confirmDelete = true
                else -> extras.onSelect(actionId)
            }
        },
    )

    if (confirmOptOut) {
        ConfirmDialog(
            title = t("contactsTasks.optOutTitle"),
            body = t("contactsTasks.optOutBody", "number" to formatPhone(contact.phone_e164)),
            confirmLabel = t("contactsTasks.optOut"),
            onConfirm = {
                haptics.reject()
                confirmOptOut = false
                saves.launch {
                    try {
                        mutations.optOut(companyId, contact.id)
                        onChanged()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), onMessage)
                    }
                }
            },
            onDismiss = {
                confirmOptOut = false
            },
            destructive = true,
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
                saves.launch {
                    try {
                        mutations.delete(companyId, contact.id)
                        onChanged()
                        onDeleted()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), onMessage)
                    }
                }
            },
            onDismiss = {
                confirmDelete = false
            },
            destructive = true,
            dismissLabel = t("contactsTasks.keepContact"),
        )
    }
}

internal suspend fun SnackbarHostState.showContactTrashUndo(
    graph: AppGraph,
    companyId: String,
    contactId: String,
    locale: String,
    onRestored: () -> Unit = {},
) {
    showUndo(
        AppStrings.translate(locale, "trash.contactDeleted"),
        AppStrings.translate(locale, "contactsTasks.deleteUndo"),
        AppStrings.translate(locale, "trash.viewTrash"),
    ) {
        try {
            RecordDeletionRepository(graph.api).restore(companyId, TrashKind.CONTACT, contactId)
            onRestored()
        } catch (failure: Exception) {
            showSnackbar(failure.userMessage(locale))
        }
    }
}
