package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val RELAX_MFA = "relax_mfa"
private const val NO_GRACE = "0"
private const val RECOMMENDED_GRACE = "14"
private val GRACE_DAYS = listOf("7", RECOMMENDED_GRACE, "30")

/**
 * The owner requires two-factor for the whole team. Turning it on only asks how long the
 * team gets. Turning it off lowers everyone's protection, so the server wants a code first.
 */
@Composable
internal fun RequireTwoFactorCard(scope: SettingsScope, company: CompanyView, onChanged: () -> Unit) {
    var policy by remember(company) {
        mutableStateOf(WorkspaceMfa(company.mfa_required_at != null, company.mfa_grace_until))
    }
    var choosingDeadline by remember { mutableStateOf(false) }
    var graceDays by remember { mutableStateOf(RECOMMENDED_GRACE) }
    var proof by remember { mutableStateOf<HandoverProof?>(null) }
    var codeRejected by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    fun changed(next: WorkspaceMfa) {
        policy = next
        choosingDeadline = false
        proof = null
        haptics.confirm()
        onChanged()
    }

    fun require() {
        busy = true
        error = null
        saves.launch {
            try {
                changed(scope.repo.setWorkspaceMfa(scope.companyId, required = true, graceDays = graceDays.toInt()))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                busy = false
            }
        }
    }

    fun relax(pending: HandoverProof, code: String?) {
        busy = true
        error = null
        coroutines.launch {
            when (val outcome = attemptHandover(scope, pending, code, alreadyOpen = proof != null, locale = locale)) {
                is HandoverOutcome.Done -> Unit
                is HandoverOutcome.NeedsCode -> {
                    codeRejected = outcome.refused
                    proof = pending.copy(kind = outcome.kind)
                }
                is HandoverOutcome.Failed -> {
                    proof = null
                    error = outcome.message
                }
            }
            busy = false
        }
    }

    SettingsCard(
        title = t("settingsMore.requireTwoFactor"),
        description = policyNote(policy, company),
        anchor = "require-two-factor",
        toggle = CardSwitch(checked = policy.required, enabled = !busy) { isOn ->
            error = null
            if (isOn) {
                choosingDeadline = true
            } else {
                relax(
                    HandoverProof(action = RELAX_MFA, label = "") { code ->
                        changed(scope.repo.setWorkspaceMfa(scope.companyId, required = false, code = code))
                    },
                    null,
                )
            }
        },
    ) {
        if (!choosingDeadline) error?.let { InlineError(it) }
    }

    if (choosingDeadline) {
        ConfirmDialog(
            title = t("settingsMore.requireTwoFactorTitle"),
            body = t("settingsMore.requireTwoFactorBody"),
            confirmLabel = t("settingsMore.requireTwoFactorConfirm"),
            pending = busy,
            error = error,
            onDismiss = {
                choosingDeadline = false
                error = null
            },
            onConfirm = ::require,
            extraContent = {
                Text(
                    t("settingsMore.graceLabel"),
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(top = 14.dp, bottom = 6.dp),
                )
                SelectField(
                    options = GRACE_DAYS.map { SelectOption(it, t("settingsMore.graceDays", "count" to it)) } +
                        SelectOption(NO_GRACE, t("settingsMore.graceNone")),
                    selected = graceDays,
                    label = t("settingsMore.graceLabel"),
                    onSelect = { graceDays = it },
                    enabled = !busy,
                )
                if (graceDays == NO_GRACE) {
                    Text(
                        listOfNotNull(
                            t("settingsMore.graceNoneWarning"),
                            t("settingsMore.graceNoneYou").takeIf { company.mfa_setup?.enrolled == false },
                        ).joinToString(" "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
        )
    }

    proof?.let { pending ->
        HandoverConfirmDialog(
            graph = scope.graph,
            kind = pending.kind,
            pending = busy,
            rejected = codeRejected,
            onConfirm = { relax(pending, it) },
            onResend = {
                coroutines.launch {
                    runCatching { scope.repo.requestHandoverCode(scope.companyId, pending.action) }
                    // Said either way. Whether an address exists is not ours to leak.
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.codeSent"))
                }
            },
            onDismiss = {
                proof = null
                codeRejected = false
            },
        )
    }
}

/** What the switch means right now: why to turn it on, when it starts, and who is ready. */
@Composable
private fun policyNote(policy: WorkspaceMfa, company: CompanyView): String {
    if (!policy.required) return t("settingsMore.requireTwoFactorOff")
    val isWaiting = parseServerTime(policy.grace_until)?.isAfter(Instant.now()) == true
    val zone = workspaceZone(company.timezone)
    return listOfNotNull(
        if (isWaiting) {
            val day = TimestampFormat.calendarDate(policy.grace_until, LocalAppLocale.current, zone)
            t("settingsMore.twoFactorRequiredFrom", "when" to day)
        } else {
            t("settingsMore.twoFactorInForce")
        },
        company.mfa_setup?.team?.let {
            t("settingsMore.twoFactorTeamReady", "enrolled" to "${it.enrolled}", "total" to "${it.total}")
        },
    ).joinToString(" ")
}
