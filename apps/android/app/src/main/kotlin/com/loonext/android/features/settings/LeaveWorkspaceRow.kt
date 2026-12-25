package com.loonext.android.features.settings

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/** Leaving a workspace yourself, without waiting for an admin to remove you. */
@Composable
internal fun LeaveWorkspaceRow(
    scope: SettingsScope,
    workspaceName: String,
    onLeft: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    SettingRow(
        label = workspaceName,
        hint = t("account.leaveHint"),
        control = {
            SecondaryButton(
                onClick = {
                    error = null
                    confirming = true
                },
                compact = true,
            ) { Text(t("account.leaveWorkspace")) }
        },
    )

    if (confirming) {
        ConfirmDialog(
            title = t("settings.leaveConfirmTitle", "workspace" to workspaceName),
            body = t("settings.leaveConfirmBody"),
            confirmLabel = t("account.leaveWorkspace"),
            pending = leaving,
            error = error,
            dismissLabel = t("settings.leaveStay"),
            onDismiss = { confirming = false },
            onConfirm = {
                error = null
                leaving = true
                coroutines.launch {
                    try {
                        scope.repo.leaveWorkspace(scope.companyId)
                        confirming = false
                        onLeft()
                    } catch (cause: Exception) {
                        error = cause.userMessage(locale)
                    } finally {
                        leaving = false
                    }
                }
            },
        )
    }
}
