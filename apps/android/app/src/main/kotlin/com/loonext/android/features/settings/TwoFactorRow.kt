package com.loonext.android.features.settings

import android.content.Intent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.loonext.android.core.auth.PasskeyStep
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/**
 * The two kinds of second factor. The rule for naming them is ported from
 * packages/shared/src/mfa-factors.ts. A kind this version does not know still reads as on:
 * somebody told it is off would set it up again.
 */
internal const val FACTOR_PASSKEY = "webauthn"
internal const val FACTOR_AUTHENTICATOR = "totp"

internal fun mfaSummaryKey(factorTypes: List<String>): String {
    val passkey = factorTypes.contains(FACTOR_PASSKEY)
    val authenticator = factorTypes.contains(FACTOR_AUTHENTICATOR)
    return when {
        passkey && authenticator -> "settingsMore.tfaBothOn"
        passkey -> "settingsMore.tfaPasskeyOn"
        authenticator -> "settingsMore.tfaAuthenticatorOn"
        else -> "settingsMore.tfaOn"
    }
}

/** Which kinds are still missing, so the card offers exactly those. */
internal fun missingFactorTypes(factorTypes: List<String>): List<String> =
    if (factorTypes.isEmpty()) {
        emptyList()
    } else {
        listOf(FACTOR_PASSKEY, FACTOR_AUTHENTICATOR).filterNot(factorTypes::contains)
    }

private sealed interface EnrolStep {
    data object Idle : EnrolStep
    data class Verify(val factorId: String, val secret: String, val uri: String) : EnrolStep
    data class Codes(val codes: List<String>) : EnrolStep
}

/**
 * Two-factor authentication: what is on, or the ways to turn it on. There is no QR code, because
 * the phone that shows it can't scan it: a button opens the authenticator app instead.
 */
@Composable
internal fun TwoFactorRow(
    scope: SettingsScope,
    canUsePasskeys: suspend () -> Boolean = { isPasskeyDomainAssociated(scope.graph.api.http) },
) {
    var refreshKey by remember { mutableIntStateOf(0) }
    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.mfa(scope.me.user_id),
        refreshKey = refreshKey,
    ) { scope.repo.mfa() }

    when (val current = state) {
        is LoadState.Loading -> ItemRow(t("settingsMore.twoFactorTitle"))

        is LoadState.Failed -> SettingRow(t("settingsMore.twoFactorTitle")) {
            LoadError(
                current.message,
                onRetry = { refreshKey++ },
                variant = LoadErrorVariant.Inline,
            )
        }

        is LoadState.Ready -> TwoFactorBody(scope, current.value, canUsePasskeys) { refreshKey++ }
    }
}

@Composable
private fun TwoFactorBody(
    scope: SettingsScope,
    mfa: MfaState,
    canUsePasskeys: suspend () -> Boolean,
    onChanged: () -> Unit,
) {
    var step by remember { mutableStateOf<EnrolStep>(EnrolStep.Idle) }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    var choosing by remember { mutableStateOf(false) }
    var confirmingOff by remember { mutableStateOf(false) }
    // Offered only once this domain has authorised the app: see PasskeyEnrolment.kt.
    var passkeysAvailable by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    val setupKeyLabel = t("settingsMore.setupKeyClipLabel")
    val factorTypes = mfa.factors.map { it.type }
    val missing = missingFactorTypes(factorTypes)

    LaunchedEffect(Unit) { passkeysAvailable = canUsePasskeys() }

    fun fail(cause: Exception) {
        actionError = cause.userMessage(locale)
        busy = false
    }

    fun beginAuthenticator() {
        busy = true
        actionError = null
        coroutines.launch {
            try {
                scope.repo.proveBeforeChange(scope.companyId)
                val token = scope.graph.api.freshSession()?.accessToken
                    ?: error(AppStrings.translate(locale, "settingsMore.signedOut"))
                val enrolled = scope.graph.supabaseAuth.enrollTotp(
                    token,
                    AppStrings.translate(locale, "settingsMore.tfaFactorName"),
                )
                val totp = enrolled["totp"] as? JsonObject
                choosing = false
                step = EnrolStep.Verify(
                    factorId = enrolled["id"]!!.toString().trim('"'),
                    secret = totp?.get("secret")?.toString()?.trim('"').orEmpty(),
                    uri = totp?.get("uri")?.toString()?.trim('"').orEmpty(),
                )
            } catch (cause: Exception) {
                fail(cause)
            } finally {
                busy = false
            }
        }
    }

    /**
     * Somebody who has recovery codes already keeps them, because a new set would quietly
     * end the one they saved.
     */
    suspend fun finishEnrolment() {
        if (scope.repo.mfa().recovery_codes_remaining > 0) {
            step = EnrolStep.Idle
            onChanged()
            scope.showMessage(AppStrings.translate(locale, "settingsMore.tfaBothOn"))
        } else {
            step = EnrolStep.Codes(scope.repo.issueRecoveryCodes(scope.companyId).codes)
        }
        choosing = false
        haptics.confirm()
    }

    fun beginPasskey() {
        busy = true
        actionError = null
        coroutines.launch {
            try {
                scope.repo.proveBeforeChange(scope.companyId)
                val token = scope.graph.api.freshSession()?.accessToken
                    ?: error(AppStrings.translate(locale, "settingsMore.signedOut"))
                val factor = scope.graph.supabaseAuth.enrollWebauthn(
                    token,
                    AppStrings.translate(locale, "settingsMore.tfaPasskeyFactorName"),
                )
                val factorId = factor["id"]!!.toString().trim('"')
                val challenge = scope.graph.supabaseAuth.challengeWebauthn(
                    token, factorId, WEBAUTHN_RP_ID, PasskeyStep.CREATE,
                )
                when (val created = createPasskey(context, challenge.optionsJson)) {
                    is PasskeyResult.Dismissed -> {
                        // They changed their mind, which is not an error.
                        scope.graph.supabaseAuth.unenrollFactor(token, factorId)
                    }

                    is PasskeyResult.Failed -> {
                        actionError = created.message
                            ?: AppStrings.translate(locale, "settingsMore.tfaPasskeyFailed")
                        scope.graph.supabaseAuth.unenrollFactor(token, factorId)
                        // A domain that refuses us cannot be retried into working.
                        if (created.domainNotAssociated) passkeysAvailable = false
                    }

                    is PasskeyResult.Answered -> {
                        val next = scope.graph.supabaseAuth.verifyWebauthn(
                            token,
                            factorId,
                            challenge.challengeId,
                            WEBAUTHN_RP_ID,
                            PasskeyStep.CREATE,
                            created.responseJson,
                        )
                        scope.graph.sessionStore.save(next.toSession())
                        finishEnrolment()
                    }
                }
            } catch (cause: Exception) {
                fail(cause)
            } finally {
                busy = false
            }
        }
    }

    fun newRecoveryCodes() {
        busy = true
        actionError = null
        coroutines.launch {
            try {
                val issued = scope.repo.issueRecoveryCodes(scope.companyId)
                choosing = false
                step = EnrolStep.Codes(issued.codes)
            } catch (cause: Exception) {
                fail(cause)
            } finally {
                busy = false
            }
        }
    }

    val title = t("settingsMore.twoFactorTitle")
    val noCodesLeft = mfa.enrolled && mfa.recovery_codes_remaining == 0
    ItemRow(
        title = title,
        // With none left, a lost phone locks its owner out, so the row says it.
        detail = if (noCodesLeft) plain(t("settingsMore.noRecoveryCodesLeft")) else null,
        state = if (noCodesLeft) {
            {
                Icon(
                    Icons.Outlined.WarningAmber,
                    contentDescription = null,
                    tint = NoteAmber.ink(),
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        } else {
            null
        },
        value = t(if (mfa.enrolled) "account.on" else "account.off"),
        onOpen = {
            actionError = null
            choosing = true
        },
    )
    // Somebody may close the sheet before the setup they started there fails.
    if (!choosing && step is EnrolStep.Idle && !confirmingOff) {
        InlineError(actionError, Modifier.announcesChanges())
    }

    if (choosing) {
        val what = t(if (mfa.enrolled) mfaSummaryKey(factorTypes) else "account.twoFactorHint")
        SettingSheet(title, plain(what), onDismiss = { choosing = false }) {
            if (mfa.enrolled) {
                if (passkeysAvailable && FACTOR_PASSKEY in missing) {
                    ItemRow(t("settingsMore.tfaAddPasskey"), enabled = !busy, onOpen = ::beginPasskey)
                    RowDivider()
                }
                if (FACTOR_AUTHENTICATOR in missing) {
                    ItemRow(t("settingsMore.tfaAddAuthenticator"), enabled = !busy, onOpen = ::beginAuthenticator)
                    RowDivider()
                }
                ItemRow(
                    t("settingsMore.newRecoveryCodes"),
                    detail = plain(codesLeft(mfa.recovery_codes_remaining)),
                    enabled = !busy,
                    onOpen = ::newRecoveryCodes,
                )
                RowDivider()
                ItemRow(
                    t("settingsMore.turnOff"),
                    enabled = !busy,
                    onOpen = {
                        actionError = null
                        choosing = false
                        confirmingOff = true
                    },
                )
            } else {
                // The passkey leads where this phone can use one.
                if (passkeysAvailable) {
                    ItemRow(
                        t("settingsMore.tfaUsePasskey"),
                        detail = plain(t("account.passkeyHint")),
                        enabled = !busy,
                        onOpen = ::beginPasskey,
                    )
                    RowDivider()
                }
                ItemRow(t("settingsMore.tfaUseAuthenticator"), enabled = !busy, onOpen = ::beginAuthenticator)
            }
            InlineError(actionError, Modifier.announcesChanges())
        }
    }

    when (val current = step) {
        is EnrolStep.Verify -> ConfirmDialog(
            title = t("settingsMore.addToAuthenticator"),
            body = t("settingsMore.addToAuthenticatorBody"),
            confirmLabel = t("settingsMore.turnItOn"),
            pending = busy,
            error = actionError,
            confirmEnabled = code.filter { it.isDigit() }.length >= 6,
            onDismiss = {
                step = EnrolStep.Idle
                code = ""
                actionError = null
            },
            onConfirm = {
                busy = true
                actionError = null
                coroutines.launch {
                    try {
                        val token = scope.graph.api.freshSession()?.accessToken
                            ?: error(
                                AppStrings.translate(locale, "settingsMore.signedOut"),
                            )
                        val challenge = scope.graph.supabaseAuth.challengeFactor(
                            token, current.factorId,
                        )
                        // A workspace that requires two-factor lets this phone in only with this new session.
                        val next = scope.graph.supabaseAuth.verifyFactor(
                            token, current.factorId, challenge, code.filter { it.isDigit() },
                        )
                        scope.graph.sessionStore.save(next.toSession())
                        finishEnrolment()
                        code = ""
                    } catch (cause: Exception) {
                        actionError =
                            AppStrings.translate(locale, "settingsMore.codeDidNotMatch")
                    } finally {
                        busy = false
                    }
                }
            },
            extraContent = {
                Spacer(Modifier.height(10.dp))
                SecondaryButton(
                    onClick = {
                        runCatching {
                            context.startActivity(Intent(Intent.ACTION_VIEW, current.uri.toUri()))
                        }.onFailure {
                            actionError = AppStrings.translate(
                                locale,
                                "settingsMore.noAuthenticatorApp",
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(t("settingsMore.openAuthenticator"))
                }
                Spacer(Modifier.height(8.dp))
                ReadOnlyLine(t("settingsMore.orEnterKey"))
                Spacer(Modifier.height(2.dp))
                Text(current.secret, style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(4.dp))
                SecondaryButton(compact = true, onClick = {
                    copyToClipboard(context, setupKeyLabel, current.secret)
                }) {
                    Text(t("settingsMore.copyKey"))
                }
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = code,
                    onValueChange = { code = it },
                    label = { Text(t("settingsMore.sixDigitCode")) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                )
            },
        )

        is EnrolStep.Codes -> RecoveryCodesDialog(
            codes = current.codes,
            onSaved = {
                step = EnrolStep.Idle
                onChanged()
                scope.showMessage(
                    AppStrings.translate(locale, "settingsMore.twoFactorOn"),
                )
            },
        )

        EnrolStep.Idle -> Unit
    }

    if (confirmingOff) {
        ConfirmDialog(
            title = t("settingsMore.turnOffTwoFactorTitle"),
            body = t("settingsMore.turnOffTwoFactorBody"),
            confirmLabel = t("settingsMore.turnItOff"),
            destructive = true,
            pending = busy,
            error = actionError,
            onDismiss = {
                confirmingOff = false
                actionError = null
            },
            onConfirm = {
                busy = true
                actionError = null
                coroutines.launch {
                    try {
                        scope.repo.turnOffTwoFactor(scope.companyId)
                        confirmingOff = false
                        onChanged()
                        scope.showMessage(
                            AppStrings.translate(locale, "settingsMore.twoFactorOff"),
                        )
                    } catch (cause: Exception) {
                        fail(cause)
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

@Composable
private fun codesLeft(count: Int): String = when (count) {
    0 -> t("settingsMore.noRecoveryCodesLeft")
    1 -> t("settingsMore.oneRecoveryCodeLeft")
    else -> t("settingsMore.recoveryCodesLeft", "count" to "$count")
}

/** These codes are shown once, so this closes only after they are copied. */
@Composable
internal fun RecoveryCodesDialog(codes: List<String>, onSaved: () -> Unit) {
    var copied by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val clipboardLabel = t("settingsMore.recoveryCodesClipLabel")
    ConfirmDialog(
        title = t("settingsMore.saveRecoveryCodes"),
        body = t("settingsMore.saveRecoveryCodesBody"),
        confirmLabel = t("settingsMore.savedThem"),
        confirmEnabled = copied,
        dismissLabel = null,
        onDismiss = {},
        onConfirm = onSaved,
        extraContent = {
            Spacer(Modifier.height(10.dp))
            Column {
                codes.forEach { entry ->
                    Text(entry, style = MaterialTheme.typography.bodyMedium)
                }
            }
            Spacer(Modifier.height(10.dp))
            SecondaryButton(
                onClick = {
                    copyToClipboard(context, clipboardLabel, codes.joinToString("\n"))
                    copied = true
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    if (copied) {
                        t("settingsMore.copied")
                    } else {
                        t("settingsMore.copyAllCodes")
                    },
                )
            }
        },
    )
}
