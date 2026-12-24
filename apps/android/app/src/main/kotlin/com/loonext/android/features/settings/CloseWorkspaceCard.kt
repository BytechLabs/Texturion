package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.OutlinedButton
import kotlinx.coroutines.launch

private const val CLOSE_WORKSPACE = "close_workspace"

private val CONSEQUENCES = listOf(
    "settings.closeWorkspaceNumberReleased",
    "settings.closeWorkspaceErased",
    "settings.closeWorkspaceRecordsKept",
)

/**
 * The owner ends the business's account. Its phone numbers can't be got back, so the
 * owner types the business's name first, and then the server wants a code.
 */
@Composable
internal fun CloseWorkspaceCard(scope: SettingsScope, workspaceName: String, onClosed: () -> Unit) {
    var isAsking by remember { mutableStateOf(false) }
    var proof by remember { mutableStateOf<HandoverProof?>(null) }
    var codeRejected by remember { mutableStateOf(false) }
    var isClosing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    fun keep() {
        isAsking = false
        proof = null
        codeRejected = false
        error = null
    }

    fun close(pending: HandoverProof, code: String?) {
        isClosing = true
        error = null
        coroutines.launch {
            when (val outcome = attemptHandover(scope, pending, code, alreadyOpen = proof != null, locale = locale)) {
                is HandoverOutcome.Done -> onClosed()
                is HandoverOutcome.NeedsCode -> {
                    codeRejected = outcome.refused
                    proof = pending.copy(kind = outcome.kind)
                }
                is HandoverOutcome.Failed -> {
                    proof = null
                    codeRejected = false
                    error = outcome.message
                }
            }
            isClosing = false
        }
    }

    SettingsCard(
        anchor = "close-workspace",
        title = t("settings.closeWorkspaceTitle"),
        description = t("settings.closeWorkspaceDescription"),
    ) {
        OutlinedButton(onClick = { isAsking = true }) { Text(t("settings.closeWorkspaceAction")) }
    }

    val pending = proof
    if (pending != null) {
        HandoverConfirmDialog(
            kind = pending.kind,
            pending = isClosing,
            rejected = codeRejected,
            onConfirm = { close(pending, it) },
            onResend = {
                coroutines.launch {
                    runCatching { scope.repo.requestHandoverCode(scope.companyId, pending.action) }
                    // Said either way. Whether an address exists is not ours to leak.
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.codeSent"))
                }
            },
            onDismiss = ::keep,
        )
    } else if (isAsking) {
        CloseWorkspaceDialog(
            workspaceName = workspaceName,
            isClosing = isClosing,
            error = error,
            onKeep = ::keep,
            onClose = {
                close(
                    HandoverProof(action = CLOSE_WORKSPACE, label = "") { code ->
                        scope.repo.closeWorkspace(scope.companyId, code)
                    },
                    null,
                )
            },
        )
    }
}

/** What closing does, and the business's name to type before the button works. */
@Composable
private fun CloseWorkspaceDialog(
    workspaceName: String,
    isClosing: Boolean,
    error: String?,
    onKeep: () -> Unit,
    onClose: () -> Unit,
) {
    var typedName by remember { mutableStateOf("") }
    ConfirmDialog(
        title = t("settings.closeWorkspaceConfirmTitle", "name" to workspaceName),
        body = t("settings.closeWorkspaceConfirmDescription"),
        confirmLabel = t("settings.closeWorkspaceConfirmAction"),
        destructive = true,
        pending = isClosing,
        error = error,
        confirmEnabled = isNameTyped(typedName, workspaceName),
        dismissLabel = t("settings.closeWorkspaceKeep"),
        onDismiss = onKeep,
        onConfirm = onClose,
        extraContent = {
            Column {
                CONSEQUENCES.forEach {
                    Text(t(it), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 10.dp))
                }
                // The export card is right above this one.
                LinkButton(onClick = onKeep, enabled = !isClosing, flush = true) {
                    Text(t("settings.closeWorkspaceExportFirst"))
                }
                OutlinedTextField(
                    value = typedName,
                    onValueChange = { typedName = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !isClosing,
                    label = { Text(t("settingsMore.typeToConfirm", "text" to workspaceName)) },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                )
            }
        },
    )
}

/** In any case, because phone keyboards add capitals of their own. */
internal fun isNameTyped(typed: String, name: String): Boolean = typed.trim().equals(name.trim(), ignoreCase = true)
