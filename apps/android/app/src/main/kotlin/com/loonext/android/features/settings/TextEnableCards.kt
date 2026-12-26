package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import com.loonext.android.core.model.allows
import com.loonext.android.core.model.explainTextingFailure
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import java.util.UUID

/** Whether the carrier is waiting for the two documents, or for better ones. */
internal fun needsDocuments(order: TextEnablementOrder): Boolean =
    order.status == TextEnablementStatus.ACTION_REQUIRED ||
        (order.status == TextEnablementStatus.PENDING && (!order.has_loa || !order.has_bill))

/** The row's one line: what is wrong, what it needs, or what it waits for. */
@Composable
private fun landlineRowLine(order: TextEnablementOrder): String = when {
    order.status == TextEnablementStatus.FAILED ->
        explainTextingFailure(order.last_error, LocalAppLocale.current)?.what
            ?: t("settingsMore.hostedStateFailedFallback")
    needsDocuments(order) -> t("settingsMore.portRowDocuments")
    else -> t("settingsMore.portRowWaiting")
}

/** What pressing a landline opened. One at a time, as for a number. */
private enum class LandlinePanel { Details, Code, Cancel }

/**
 * Texting being added to a landline. Pressing it opens where it stands. Calls stay with
 * the current carrier, whose review reports no progress, so it says one thing at a time.
 * A finished one is a number like any other, with a row of its own. Same as
 * apps/web/src/components/settings/landline-row.tsx.
 */
@Composable
internal fun LandlineRow(
    scope: SettingsScope,
    order: TextEnablementOrder,
    /** The app's banner is about this one, so its button opens it. */
    isNamedByBanner: Boolean,
    onChanged: () -> Unit,
) {
    val opensItself = isNamedByBanner && LocalSettingsAnchor.current == NEEDS_YOU_ANCHOR
    var panel by remember { mutableStateOf<LandlinePanel?>(null) }
    var hasOpenedItself by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(opensItself) {
        if (opensItself && !hasOpenedItself) {
            hasOpenedItself = true
            panel = LandlinePanel.Details
        }
    }
    val close = { panel = null }

    ItemRow(
        title = formatPhone(order.phone_e164),
        copyValue = order.phone_e164,
        detail = plain(landlineRowLine(order)),
        detailLines = Int.MAX_VALUE,
        state = {
            if (landlineNeedsSomebody(order)) {
                ActionNeededPill()
            } else {
                StatusPill(t("settingsMore.hostedAdding"), PillTone.Neutral)
            }
        },
        onOpen = { panel = LandlinePanel.Details },
    )

    when (panel) {
        null -> Unit
        LandlinePanel.Details ->
            LandlineSheet(scope, order, onOpen = { panel = it }, onDismiss = close, onChanged = onChanged)
        LandlinePanel.Code -> SettingSheet(
            title = t("settingsMore.hostedVerifyTitle"),
            body = plain(t("settingsMore.hostedVerifyBody", "number" to formatPhone(order.phone_e164))),
            onDismiss = close,
        ) {
            LandlineCode(
                scope,
                order,
                onVerified = {
                    close()
                    onChanged()
                },
            )
        }
        LandlinePanel.Cancel -> CancelLandlineDialog(scope, order, onDismiss = close, onChanged = onChanged)
    }
}

/** Where a landline stands, what the carrier needs, and what can be done about it. */
@Composable
private fun LandlineSheet(
    scope: SettingsScope,
    order: TextEnablementOrder,
    onOpen: (LandlinePanel) -> Unit,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val hasFailed = order.status == TextEnablementStatus.FAILED
    // #722: each action also needs the server's list to offer it.
    val canManage = SettingsRoleGate.canManageNumbers(scope.role)
    val canVerify = canManage && !hasFailed
    val canCancel = SettingsRoleGate.canCancelTextEnablement(scope.role) && order.allowed_actions.allows("cancel")
    val hasAnswered = order.status == TextEnablementStatus.ACTION_REQUIRED && order.has_loa && order.has_bill
    val canResubmit = canManage && (hasFailed || hasAnswered) && order.allowed_actions.allows("resubmit")
    val sentence = when {
        hasFailed -> explainTextingFailure(order.last_error, LocalAppLocale.current)?.let { "${it.what} ${it.fix}" }
            ?: t("settingsMore.hostedStateFailedFallback")
        needsDocuments(order) -> t("settingsMore.hostedStateActionRequired")
        order.status == TextEnablementStatus.PENDING -> t("settingsMore.hostedStatePending")
        else -> t("settingsMore.hostedStateInProgress")
    }

    SettingSheet(title = t("settingsMore.hostedAdding"), onDismiss = onDismiss) {
        CopyablePhoneNumber(
            order.phone_e164,
            label = formatPhone(order.phone_e164),
            style = MaterialTheme.typography.titleMedium,
        )
        if (landlineNeedsSomebody(order)) {
            WithWarningSign { Text(sentence, style = MaterialTheme.typography.bodyMedium) }
            Spacer(Modifier.height(12.dp))
            if (canManage && order.allowed_actions.allows("upload_documents")) {
                TextEnableDocumentsRow(scope, order, onChanged)
            } else if (!canManage) {
                ReadOnlyLine(
                    t(if (hasFailed) "settingsMore.hostedAskOwnerToFix" else "settingsMore.hostedOwnerUploads"),
                )
            }
        } else {
            Text(sentence, style = MaterialTheme.typography.bodyMedium)
        }
        if (canResubmit) ResubmitLandline(scope, order, onChanged)
        Spacer(Modifier.height(16.dp))
        val divider = @Composable { HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant) }
        if (canVerify) {
            divider()
            ItemRow(
                t("settingsMore.hostedVerifyTitle"),
                detail = plain(t("settingsMore.hostedVerifyWhen")),
                onOpen = { onOpen(LandlinePanel.Code) },
            )
        }
        if (canCancel) {
            divider()
            ItemRow(t("settingsMore.hostedCancelAction"), onOpen = { onOpen(LandlinePanel.Cancel) })
        }
    }
}

@Composable
private fun ResubmitLandline(scope: SettingsScope, order: TextEnablementOrder, onChanged: () -> Unit) {
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    InlineError(error)
    Button(
        onClick = {
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.resubmitTextEnablement(scope.companyId, order.id)
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.hostedResubmitted"))
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
        enabled = !pending,
        modifier = Modifier.padding(top = 12.dp),
    ) { Text(t(if (pending) "settingsMore.resubmitting" else "settingsMore.resubmit")) }
}

@Composable
private fun CancelLandlineDialog(
    scope: SettingsScope,
    order: TextEnablementOrder,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    ConfirmDialog(
        title = t("settingsMore.hostedCancelTitle", "number" to formatPhone(order.phone_e164)),
        body = t("settingsMore.hostedCancelBody"),
        confirmLabel = t("settingsMore.hostedCancelAction"),
        destructive = true,
        pending = pending,
        error = error,
        dismissLabel = t("settingsMore.hostedKeepGoing"),
        onDismiss = onDismiss,
        onConfirm = {
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.cancelTextEnablement(scope.companyId, order.id)
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.hostedCancelled"))
                    onDismiss()
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
    )
}

@Composable
private fun TextEnableDocumentsRow(
    scope: SettingsScope,
    order: TextEnablementOrder,
    onChanged: () -> Unit,
) {
    var uploading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val picker = rememberDocumentPicker(
        accepts = DocumentRules.Landline,
        onPicked = { upload ->
            uploading = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.uploadTextEnablementDocuments(
                        scope.companyId, order.id, listOf(upload), locale,
                    )
                    scope.showMessage(
                        AppStrings.translate(
                            locale,
                            if (upload.fieldName == "loa") {
                                "settingsMore.loaUploaded"
                            } else {
                                "settingsMore.plainBillUploaded"
                            },
                        ),
                    )
                    onChanged()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    uploading = false
                }
            }
        },
        onError = { message -> error = message },
    )

    ReadOnlyLine(t("settingsMore.hostedDocsNote"))
    FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SecondaryButton(
            onClick = { picker.pick("loa") },
            enabled = !uploading,
            compact = true,
        ) {
            Text(
                if (order.has_loa) {
                    t("settingsMore.replaceLoa")
                } else {
                    t("settingsMore.uploadLoa")
                },
            )
        }
        SecondaryButton(
            onClick = { picker.pick("bill") },
            enabled = !uploading,
            compact = true,
        ) {
            Text(
                if (order.has_bill) {
                    t("settingsMore.replaceBill")
                } else {
                    t("settingsMore.uploadBill")
                },
            )
        }
    }
    if (uploading) {
        Text(
            t("settingsMore.uploading"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
    InlineError(error)
}

/** The carrier's optional proof that the number is theirs: a code sent to the number itself. */
@Composable
private fun LandlineCode(
    scope: SettingsScope,
    order: TextEnablementOrder,
    onVerified: () -> Unit,
) {
    var code by remember(order.id) { mutableStateOf("") }
    var requesting by remember { mutableStateOf(false) }
    var verifying by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var codeSent by remember(order.id) { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    fun requestCode(method: String) {
        requesting = true
        error = null
        coroutines.launch {
            try {
                scope.repo.requestVerificationCode(scope.companyId, order.id, method)
                codeSent = true
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        if (method == "sms") {
                            "settingsMore.codeSentBySms"
                        } else {
                            "settingsMore.codeComingByCall"
                        },
                    ),
                )
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                requesting = false
            }
        }
    }

    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val canAsk = !requesting && !verifying
        val call = @Composable { Text(t("settingsMore.hostedCallWithCode")) }
        // First, since most landlines can't get a text.
        if (codeSent) {
            SecondaryButton(onClick = { requestCode("call") }, enabled = canAsk) { call() }
        } else {
            Button(onClick = { requestCode("call") }, enabled = canAsk) { call() }
        }
        SecondaryButton(onClick = { requestCode("sms") }, enabled = canAsk) {
            Text(t("settingsMore.hostedTextACode"))
        }
    }
    if (codeSent) {
        Row(
            modifier = Modifier.padding(top = 6.dp),
            verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = code,
                onValueChange = { next ->
                    if (next.length <= 16) code = next
                },
                modifier = Modifier.weight(1f),
                singleLine = true,
                enabled = !verifying,
                label = { Text(t("settingsMore.verificationCode")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = {
                    verifying = true
                    error = null
                    coroutines.launch {
                        try {
                            scope.repo.submitVerificationCode(
                                scope.companyId, order.id, code.trim(),
                            )
                            scope.showMessage(
                                AppStrings.translate(
                                    locale,
                                    "settingsMore.numberVerified",
                                ),
                            )
                            onVerified()
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            verifying = false
                        }
                    }
                },
                enabled = !verifying && code.isNotBlank(),
            ) {
                Text(
                    if (verifying) {
                        t("settingsMore.checking")
                    } else {
                        t("settingsMore.verify")
                    },
                )
            }
        }
    }
    InlineError(error)
}

@Composable
internal fun StartTextEnableDialog(
    scope: SettingsScope,
    onDismiss: () -> Unit,
    onCreated: () -> Unit,
) {
    var phoneInput by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    ConfirmDialog(
        title = t("settingsMore.addNumberLandline"),
        body = t("settingsMore.textEnableDialogBody"),
        confirmLabel = t("settingsMore.textEnableStartAction"),
        pending = pending,
        error = error,
        onDismiss = onDismiss,
        onConfirm = {
            val e164 = normalizeNanpInput(phoneInput)
            if (e164 == null) {
                error = AppStrings.translate(locale, "settingsMore.enterFullNanp")
                return@ConfirmDialog
            }
            pending = true
            error = null
            coroutines.launch {
                try {
                    scope.repo.createTextEnablement(scope.companyId, idempotencyKey, e164)
                    scope.showMessage(
                        AppStrings.translate(locale, "settingsMore.textEnableStarted"),
                    )
                    onCreated()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
        extraContent = {
            OutlinedTextField(
                value = phoneInput,
                onValueChange = { phoneInput = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp),
                singleLine = true,
                enabled = !pending,
                label = { Text(t("settingsMore.landlineNumberLabel")) },
                placeholder = { Text(t("settingsMore.phoneSample")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            )
        },
    )
}
