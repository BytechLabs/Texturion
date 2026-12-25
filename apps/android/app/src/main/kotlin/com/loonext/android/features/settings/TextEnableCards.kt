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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import java.util.UUID

/** Whether the carrier is waiting for the two documents, or for better ones. */
internal fun needsDocuments(order: TextEnablementOrder): Boolean =
    order.status == TextEnablementStatus.ACTION_REQUIRED ||
        (order.status == TextEnablementStatus.PENDING && (!order.has_loa || !order.has_bill))

private val REVIEW_STATUSES = setOf(
    TextEnablementStatus.PENDING,
    TextEnablementStatus.ACTION_REQUIRED,
    TextEnablementStatus.IN_PROGRESS,
)

/**
 * Texting being added to a landline (#157). Calls stay with the current carrier,
 * which reviews the request over a few business days. Drawn only for an open
 * order: a finished one is a number like any other. Same as
 * apps/web/src/components/settings/text-enable-card.tsx.
 */
@Composable
internal fun TextEnableCard(
    scope: SettingsScope,
    order: TextEnablementOrder,
    anchor: String? = null,
    onChanged: () -> Unit,
) {
    val canManage = SettingsRoleGate.canManageNumbers(scope.role)
    val canCancel = SettingsRoleGate.canCancelTextEnablement(scope.role)
    var busy by remember { mutableStateOf(false) }
    var cancelling by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    val hasFailed = order.status == TextEnablementStatus.FAILED
    val needsDocuments = needsDocuments(order)

    SettingsCard(
        title = formatPhone(order.phone_e164),
        description = t("settingsMore.hostedAdding"),
        anchor = anchor,
        phoneNumber = order.phone_e164,
    ) {
        if (hasFailed || needsDocuments) {
            ActionNeededPill()
            Spacer(Modifier.height(6.dp))
        }
        ReadOnlyLine(
            when {
                hasFailed -> explainTextingFailure(order.last_error, locale)?.let { "${it.what} ${it.fix}" }
                    ?: t("settingsMore.hostedStateFailedFallback")
                needsDocuments -> t("settingsMore.hostedStateActionRequired")
                order.status == TextEnablementStatus.PENDING -> t("settingsMore.hostedStatePending")
                else -> t("settingsMore.hostedStateInProgress")
            },
        )

        if (hasFailed || needsDocuments) {
            Spacer(Modifier.height(8.dp))
            // #722: each control also needs the server's list to offer its action.
            if (canManage && order.allowed_actions.allows("upload_documents")) {
                TextEnableDocumentsRow(scope, order, onChanged)
            } else if (!canManage) {
                ReadOnlyLine(
                    t(if (hasFailed) "settingsMore.hostedAskOwnerToFix" else "settingsMore.hostedOwnerUploads"),
                )
            }
        }
        if (canManage && order.status in REVIEW_STATUSES) {
            Spacer(Modifier.height(8.dp))
            VerificationRow(scope, order, onChanged)
        }

        InlineError(actionError)
        val hasAnswered = order.status == TextEnablementStatus.ACTION_REQUIRED && order.has_loa && order.has_bill
        val canResubmit = canManage && (hasFailed || hasAnswered) && order.allowed_actions.allows("resubmit")
        FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (canResubmit) {
                Button(
                    onClick = {
                        busy = true
                        actionError = null
                        coroutines.launch {
                            try {
                                scope.repo.resubmitTextEnablement(scope.companyId, order.id)
                                scope.showMessage(
                                    AppStrings.translate(
                                        locale,
                                        "settingsMore.hostedResubmitted",
                                    ),
                                )
                                onChanged()
                            } catch (cause: Exception) {
                                actionError = cause.userMessage(locale)
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = !busy,
                ) {
                    Text(
                        if (busy) {
                            t("settingsMore.resubmitting")
                        } else {
                            t("settingsMore.resubmit")
                        },
                    )
                }
            }
            if (canCancel && order.allowed_actions.allows("cancel")) {
                SecondaryButton(
                    onClick = { cancelling = true },
                    enabled = !busy,
                    color = MaterialTheme.colorScheme.error,
                    compact = !canResubmit,
                ) { Text(t("settingsMore.hostedCancelAction")) }
            }
        }
    }

    if (cancelling) {
        ConfirmDialog(
            title = t("settingsMore.hostedCancelTitle", "number" to formatPhone(order.phone_e164)),
            body = t("settingsMore.hostedCancelBody"),
            confirmLabel = t("settingsMore.hostedCancelAction"),
            destructive = true,
            pending = busy,
            error = actionError,
            dismissLabel = t("settingsMore.hostedKeepGoing"),
            onDismiss = { cancelling = false },
            onConfirm = {
                busy = true
                actionError = null
                coroutines.launch {
                    try {
                        scope.repo.cancelTextEnablement(scope.companyId, order.id)
                        cancelling = false
                        scope.showMessage(
                            AppStrings.translate(locale, "settingsMore.hostedCancelled"),
                        )
                        onChanged()
                    } catch (cause: Exception) {
                        actionError = cause.userMessage(locale)
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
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

@Composable
private fun VerificationRow(
    scope: SettingsScope,
    order: TextEnablementOrder,
    onChanged: () -> Unit,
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

    ReadOnlyLine(t("settingsMore.hostedVerifyBody", "number" to formatPhone(order.phone_e164)))
    FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SecondaryButton(
            onClick = { requestCode("sms") },
            enabled = !requesting && !verifying,
            compact = true,
        ) { Text(t("settingsMore.textMeTheCode")) }
        SecondaryButton(
            onClick = { requestCode("call") },
            enabled = !requesting && !verifying,
            compact = true,
        ) { Text(t("settingsMore.callMeInstead")) }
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
                            onChanged()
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
