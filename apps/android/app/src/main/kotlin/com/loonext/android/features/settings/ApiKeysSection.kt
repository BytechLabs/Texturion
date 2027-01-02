package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ApiKey
import com.loonext.android.core.model.ApiKeyList
import com.loonext.android.core.model.CreateApiKeyBody
import com.loonext.android.ui.common.ButtonRow
import com.loonext.android.ui.common.CheckRow
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.timeInWords
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Everything a key can be allowed to do, in the server's order. */
private val SCOPES = listOf(
    "conversations:read",
    "messages:read",
    "messages:send",
    "contacts:read",
    "contacts:write",
    "tasks:read",
    "tasks:write",
    "webhooks:manage",
)

/** Reading only: what a key can do should be chosen, and most apps only read. */
private val DEFAULT_SCOPES = SCOPES.filter { it.endsWith(":read") }

/** Mirrors `apiKeyScopeLabelKey` in packages/shared. */
private fun scopeLabelKey(scope: String): String {
    val camel = Regex(""":(\w)""").replace(scope) { it.groupValues[1].uppercase() }
    return "apiKeys.scope.$camel"
}

/**
 * #243 — API keys. Parity with the web's /settings/api-keys. "Last used" is on each row,
 * because the question here is whether a key can be switched off safely.
 */
@Composable
fun ApiKeysSection(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<ApiKeyList>>(LoadState.Loading) }
    var isCreating by remember { mutableStateOf(false) }
    var newToken by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(scope.companyId, refreshKey) {
        try {
            state = LoadState.Ready(scope.repo.apiKeys(scope.companyId))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if (state is LoadState.Ready) scope.showMessage(cause.userMessage(locale))
            else state = LoadState.Failed(cause.userMessage(locale))
        }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val (live, switchedOff) = current.value.keys.partition { it.revokedAt == null }
            val cap = current.value.cap
            val limit = t("apiKeys.capReached", "count" to cap.toString()).takeIf { cap > 0 && live.size >= cap }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                DeveloperIntro(t("apiKeys.intro"))

                newToken?.let { token ->
                    ShownOnceCard(
                        title = t("apiKeys.tokenTitle"),
                        body = t("apiKeys.tokenBody"),
                        secret = token,
                        copyLabel = t("apiKeys.tokenCopy"),
                        copiedLabel = t("apiKeys.tokenCopied"),
                        doneLabel = t("apiKeys.tokenDone"),
                        onDone = { newToken = null },
                    )
                }

                if (live.isNotEmpty()) {
                    PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                            live.forEachIndexed { index, key ->
                                if (index > 0) RowDivider()
                                ApiKeyRow(scope, key, onSwitchedOff = { refreshKey++ })
                            }
                        }
                    }
                }

                when {
                    isCreating -> CreateApiKeyCard(
                        scope = scope,
                        onCancel = { isCreating = false },
                        onCreated = { token ->
                            isCreating = false
                            newToken = token
                            refreshKey++
                        },
                    )
                    live.isEmpty() -> SettingsCard(title = t("apiKeys.empty")) {
                        SecondaryButton(onClick = { isCreating = true }) { Text(t("apiKeys.createAction")) }
                    }
                    else -> AddAnotherButton(t("apiKeys.createAction"), limit) { isCreating = true }
                }

                if (switchedOff.isNotEmpty()) SwitchedOffKeysCard(scope, switchedOff)
            }
        }
    }
}

@Composable
private fun CreateApiKeyCard(
    scope: SettingsScope,
    onCancel: () -> Unit,
    onCreated: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutineScope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf(DEFAULT_SCOPES) }
    var isSaving by remember { mutableStateOf(false) }

    SettingsCard(title = t("apiKeys.createTitle"), anchor = "api-key-create") {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(t("apiKeys.nameLabel")) },
            placeholder = { Text(t("apiKeys.namePlaceholder")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        Text(
            t("apiKeys.scopesLabel"),
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(top = 16.dp),
        )
        ReadOnlyLine(t("apiKeys.scopesHint"), Modifier.padding(top = 2.dp, bottom = 4.dp))
        SCOPES.forEach { scopeName ->
            CheckRow(
                label = t(scopeLabelKey(scopeName)),
                checked = scopeName in picked,
                onCheckedChange = { on -> picked = if (on) picked + scopeName else picked - scopeName },
            )
        }

        ButtonRow(Modifier.padding(top = 12.dp)) {
            Button(
                enabled = !isSaving && name.isNotBlank() && picked.isNotEmpty(),
                onClick = {
                    isSaving = true
                    coroutineScope.launch {
                        try {
                            val body = CreateApiKeyBody(name = name.trim(), scopes = SCOPES.filter { it in picked })
                            onCreated(scope.repo.createApiKey(scope.companyId, body).tokenOnce)
                        } catch (cause: CancellationException) {
                            throw cause
                        } catch (cause: Exception) {
                            scope.showMessage(cause.userMessage(locale))
                        } finally {
                            isSaving = false
                        }
                    }
                },
            ) { Text(t(if (isSaving) "apiKeys.savingAction" else "apiKeys.saveAction")) }
            SecondaryButton(onClick = onCancel) { Text(t("apiKeys.cancelAction")) }
        }
    }
}

/**
 * One key. Pressing it opens its code, what it can do, and Switch off. One that is switched
 * off already says when.
 */
@Composable
private fun ApiKeyRow(scope: SettingsScope, apiKey: ApiKey, onSwitchedOff: () -> Unit = {}) {
    var isOpen by remember { mutableStateOf(false) }
    var isConfirming by remember { mutableStateOf(false) }
    val usage = timeInWords { time ->
        apiKey.lastUsedAt?.let { t("apiKeys.lastUsed", "when" to time(it)) } ?: t("apiKeys.neverUsed")
    }
    val switchedOff = apiKey.revokedAt?.let { iso -> timedText { time -> time(iso) } }

    ItemRow(
        title = apiKey.name,
        detail = usage.takeIf { switchedOff == null },
        value = switchedOff?.visible,
        valueSpoken = switchedOff?.spoken,
        onOpen = { isOpen = true },
    )
    if (isOpen) {
        SettingSheet(
            title = apiKey.name,
            body = plain("${apiKey.tokenPrefix}…"),
            onDismiss = { isOpen = false },
        ) {
            apiKey.scopes.forEach { ScopeLine(t(scopeLabelKey(it))) }
            if (switchedOff == null) {
                SecondaryButton(
                    onClick = {
                        isOpen = false
                        isConfirming = true
                    },
                    modifier = Modifier.padding(top = 12.dp),
                ) { Text(t("apiKeys.revokeAction")) }
            }
        }
    }
    if (isConfirming) SwitchOffDialog(scope, apiKey, onSwitchedOff, onDismiss = { isConfirming = false })
}

@Composable
private fun ScopeLine(label: String) {
    Row(
        Modifier.padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            Icons.Outlined.Check,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Small),
        )
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun SwitchOffDialog(
    scope: SettingsScope,
    apiKey: ApiKey,
    onSwitchedOff: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutineScope = rememberCoroutineScope()
    var isBusy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val body = timeInWords { time ->
        listOfNotNull(
            t("apiKeys.revokeBody"),
            apiKey.lastUsedAt?.let { t("apiKeys.revokeUsedWarning", "when" to time(it)) },
        ).joinToString(" ")
    }
    ConfirmDialog(
        title = t("apiKeys.revokeTitle", "name" to apiKey.name),
        body = body.visible,
        bodySpoken = body.spoken,
        confirmLabel = t("apiKeys.revokeConfirm"),
        dismissLabel = t("apiKeys.keepIt"),
        destructive = true,
        pending = isBusy,
        error = error,
        onConfirm = {
            isBusy = true
            error = null
            coroutineScope.launch {
                try {
                    scope.repo.revokeApiKey(scope.companyId, apiKey.id)
                    onDismiss()
                    onSwitchedOff()
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    isBusy = false
                }
            }
        },
        onDismiss = onDismiss,
    )
}

/** Kept, because "what did we switch off, and when" gets asked after a leak. */
@Composable
private fun SwitchedOffKeysCard(scope: SettingsScope, keys: List<ApiKey>) {
    var isOpen by remember { mutableStateOf(false) }
    PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            ItemRow(t("apiKeys.revoked"), isExpanded = isOpen) { isOpen = !isOpen }
            if (isOpen) {
                keys.forEach { key ->
                    RowDivider()
                    ApiKeyRow(scope, key)
                }
            }
        }
    }
}
