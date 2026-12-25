package com.loonext.android.features.settings

import android.icu.text.ListFormatter
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import java.util.Locale
import kotlinx.coroutines.launch

/** Deleting your own account. An owner first hands over or closes what they own. */
@Composable
internal fun DeleteAccountRow(
    scope: SettingsScope,
    onDeleted: () -> Unit,
    onOpenSetting: (SettingsSection, String) -> Unit,
) {
    val owned = scope.me.memberships.filter { it.role == MemberRole.OWNER }.map { it.name }
    if (owned.isNotEmpty()) {
        OwnerCannotDelete(owned, ownsThisWorkspace = scope.role == MemberRole.OWNER, onOpenSetting)
        return
    }

    var confirming by remember { mutableStateOf(false) }
    SettingRow(
        label = t("account.yourAccount"),
        hint = t("account.deleteHint"),
        control = {
            SecondaryButton(
                onClick = { confirming = true },
                color = MaterialTheme.colorScheme.error,
                compact = true,
            ) { Text(t("account.deleteAccount")) }
        },
    )
    if (confirming) DeleteAccountDialog(scope, onDismiss = { confirming = false }, onDeleted)
}

@Composable
private fun OwnerCannotDelete(
    owned: List<String>,
    ownsThisWorkspace: Boolean,
    onOpenSetting: (SettingsSection, String) -> Unit,
) {
    val locale = LocalAppLocale.current
    SettingRow(
        label = t("account.yourAccount"),
        hint = t(
            if (owned.size == 1) "account.ownsOne" else "account.ownsMany",
            "workspaces" to ListFormatter.getInstance(Locale.forLanguageTag(locale)).format(owned),
        ),
    ) {
        if (ownsThisWorkspace) {
            ButtonFlow(Modifier.padding(top = 4.dp)) {
                SecondaryButton(
                    onClick = { onOpenSetting(SettingsSection.Team, "ownership") },
                    compact = true,
                ) { Text(t("account.changeOwner")) }
                SecondaryButton(
                    onClick = { onOpenSetting(SettingsSection.Workspace, "close-workspace") },
                    compact = true,
                ) { Text(t("account.closeWorkspace")) }
            }
        }
    }
}

@Composable
private fun DeleteAccountDialog(
    scope: SettingsScope,
    onDismiss: () -> Unit,
    onDeleted: () -> Unit,
) {
    // Said until the server answers that there is none.
    var hasOpenWork by remember { mutableStateOf(true) }
    var typed by remember { mutableStateOf("") }
    var deleting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val word = t("account.deleteWord")

    LaunchedEffect(Unit) {
        runCatching { scope.repo.accountDeletionPreview() }
            .onSuccess { hasOpenWork = it.openWork > 0 }
    }

    ConfirmDialog(
        title = t("account.deleteTitle"),
        body = t("account.deleteSignedOut"),
        confirmLabel = t("account.deleteAccount"),
        destructive = true,
        pending = deleting,
        error = error,
        confirmEnabled = typed.trim().equals(word, ignoreCase = true),
        dismissLabel = t("settings.deleteKeep"),
        onDismiss = onDismiss,
        onConfirm = {
            error = null
            deleting = true
            coroutines.launch {
                try {
                    scope.repo.deleteAccount()
                    onDismiss()
                    onDeleted()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    deleting = false
                }
            }
        },
        extraContent = {
            // Somebody deleting their account may expect their texts to go too.
            listOfNotNull(
                t("account.deleteWorkGoesBack").takeIf { hasOpenWork },
                t("account.deleteRecordStays"),
                t("account.deleteEmail"),
            ).forEach { line ->
                Text(
                    line,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = typed,
                onValueChange = { typed = it },
                singleLine = true,
                enabled = !deleting,
                modifier = Modifier.fillMaxWidth(),
                label = { Text(t("settings.deleteTypeToConfirm", "word" to word)) },
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.None,
                    autoCorrectEnabled = false,
                ),
            )
        },
    )
}
