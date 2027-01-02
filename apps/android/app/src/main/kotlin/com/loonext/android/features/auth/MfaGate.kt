package com.loonext.android.features.auth

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.settings.PasskeyResult
import com.loonext.android.features.settings.RecoveryCodesDialog
import com.loonext.android.features.settings.SecondFactors
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.proveFactor
import com.loonext.android.features.settings.proveWithPasskey
import com.loonext.android.features.settings.secondFactors
import com.loonext.android.features.settings.usePasskey
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * #496/#314 — the two-factor wall, and the way through it.
 *
 * #496 is the reason it exists at all: "I am able to login without any 2fa
 * codes even though 2fa is enabled." GoTrue signs a password login in at `aal1`
 * and expects the APPLICATION to ask for the code; nothing in it refuses the
 * session on its own, and before this nothing on any client asked. So "two
 * factor is on" meant a factor existed and a password still opened everything.
 *
 * One screen with two states rather than two screens, because the question is
 * one question — "prove your second factor" — and the answer only differs in
 * whether they have one yet:
 *
 *   * ENROLLED (#496) — use their passkey, or enter the code from the app.
 *   * NOT ENROLLED (#314) — the WORKSPACE requires a factor and this person has
 *     none, so the first step is getting one. Never shipped to the phones when
 *     #314 landed, which meant an Android user in an enforcing workspace met a
 *     bare "Couldn't load your workspace." — a lockout with no explanation and
 *     no route out.
 *
 * The design constraint is not friction, it is LOCKOUT: an authenticator lives
 * on a phone, and this IS the phone. Somebody who lost or replaced it must see
 * the way out without hunting, so the recovery path is on screen rather than
 * behind a menu — and it says plainly what it costs, because burning a code
 * REMOVES the factor rather than letting them past it once.
 */
private sealed interface GateStep {
    data object Loading : GateStep

    data object LoadFailed : GateStep

    /** Has a passkey: one touch. */
    data class Passkey(val factorId: String) : GateStep

    /** Has an authenticator app: ask for the six digits. */
    data object Challenge : GateStep

    /** Has none and the workspace insists. Setting one up may ask for an emailed code first. */
    data object Start : GateStep

    data class Enrol(val factorId: String, val uri: String, val secret: String) : GateStep

    data class Codes(val codes: List<String>) : GateStep

    /** The authenticator is gone. Burning a code turns the factor OFF. */
    data object Recovery : GateStep
}

/** Every way in this person has, the easiest first. */
private fun waysIn(factors: SecondFactors): List<GateStep> = listOfNotNull(
    factors.passkey?.let(GateStep::Passkey),
    GateStep.Challenge.takeIf { factors.code != null },
    GateStep.Recovery,
)

/**
 * One other way at a time under [current]: after the last comes the first again. Somebody
 * who typed nothing yet may have left the passkey by mistake, so the code names both.
 */
private fun otherWaysIn(factors: SecondFactors, current: GateStep): List<GateStep> {
    val ways = waysIn(factors)
    val next = ways[(ways.indexOf(current) + 1) % ways.size]
    return ways.filter { it != current && (current is GateStep.Challenge || it == next) }
}

@Composable
fun MfaGate(
    graph: AppGraph,
    /** True when the WORKSPACE demands a factor this person does not have. */
    enrolmentRequired: Boolean,
    onSatisfied: () -> Unit,
    onSignOut: () -> Unit,
    askForPasskey: suspend (Context, String) -> PasskeyResult = { from, options -> usePasskey(from, options) },
) {
    var step by remember(enrolmentRequired) {
        mutableStateOf(if (enrolmentRequired) GateStep.Start else GateStep.Loading)
    }
    var factors by remember { mutableStateOf(SecondFactors()) }
    var attempt by remember { mutableIntStateOf(0) }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val repo = remember(graph) { SettingsRepository(graph.api) }

    /*
     * #228 — the failure sentences, resolved HERE.
     *
     * Every one of them is assigned from inside a `scope.launch { }` or a
     * `runCatching { }.onFailure { }`, and neither is a composable scope, so
     * `t()` cannot be called at the point the failure happens. Reading them
     * once in composition and letting the lambdas close over the result keeps
     * the words in the reader's language without moving the error state out of
     * this function.
     */
    val codeRejected = t("auth.mfaCodeRejected")
    val recoveryRejected = t("auth.mfaRecoveryRejected")
    val passkeyFailed = t("auth.mfaPasskeyFailed")
    val noAuthenticator = t("auth.mfaNoAuthenticator")
    val setupFailed = t("auth.mfaSetupFailed")
    val locale = LocalAppLocale.current

    fun start() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                repo.proveBeforeChange(graph.prefs.currentCompanyId())
                val token = graph.api.freshSession()?.accessToken ?: error("signed out")
                val enrolled = graph.supabaseAuth.enrollTotp(token, "Loonext")
                val totp = enrolled["totp"]?.jsonObject
                step = GateStep.Enrol(
                    factorId = enrolled["id"]!!.jsonPrimitive.content,
                    uri = totp?.get("uri")?.jsonPrimitive?.content.orEmpty(),
                    secret = totp?.get("secret")?.jsonPrimitive?.content.orEmpty(),
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = (cause as? ApiException)?.userMessage(locale) ?: setupFailed
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(enrolmentRequired, attempt) {
        if (enrolmentRequired) return@LaunchedEffect
        step = GateStep.Loading
        step = try {
            factors = repo.secondFactors()
            waysIn(factors).first()
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            GateStep.LoadFailed
        }
    }

    fun verify(factorId: String?) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                // Without the newer session the app keeps presenting the old aal1 token and
                // the gate never opens.
                proveFactor(graph, repo, code, only = factorId)
                // Codes are issued only after the factor is verified: a set
                // handed out before the app is proven working would be recovery
                // for a lock that was never fitted.
                val issued = if (factorId == null) {
                    null
                } else {
                    runCatching {
                        repo.issueRecoveryCodes(graph.prefs.currentCompanyId()).codes
                    }.getOrNull()
                }
                code = ""
                if (issued == null) onSatisfied() else step = GateStep.Codes(issued)
            } catch (cause: Exception) {
                // One message for every failure mode: telling a wrong code apart
                // from an expired one helps an attacker more than the person
                // holding the phone, who tries the next one either way.
                error = codeRejected
            } finally {
                busy = false
            }
        }
    }

    fun provePasskey(factorId: String) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                graph.proveWithPasskey(context, factorId, askForPasskey)
                onSatisfied()
            } catch (cause: Exception) {
                error = passkeyFailed
            } finally {
                busy = false
            }
        }
    }

    fun recover() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                repo.recoverWithCode(code.trim())
                // The factor is gone, so this session no longer needs lifting.
                // Settings will show two-factor as off, which is the honest
                // state and the prompt to set it up again.
                code = ""
                onSatisfied()
            } catch (cause: Exception) {
                error = recoveryRejected
            } finally {
                busy = false
            }
        }
    }

    val current = step
    Column(
        modifier = Modifier
            .fillMaxSize()
            // In large text, on its side or above the keyboard it scrolls, or nobody gets past it.
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (current is GateStep.Codes) {
            RecoveryCodesDialog(codes = current.codes, onSaved = onSatisfied)
            return@Column
        }
        if (current is GateStep.Loading) {
            CircularProgressIndicator()
            return@Column
        }
        if (current is GateStep.LoadFailed) {
            LoadError(message = null, onRetry = { attempt += 1 }, variant = LoadErrorVariant.Card)
            SecondaryButton(onClick = onSignOut, compact = true) { Text(t("auth.signOut")) }
            return@Column
        }

        Text(
            when (current) {
                GateStep.Start, is GateStep.Enrol -> t("auth.mfaEnrolTitle")
                is GateStep.Passkey -> t("auth.mfaPasskeyTitle")
                GateStep.Recovery -> t("auth.mfaRecoveryTitle")
                else -> t("auth.mfaChallengeTitle")
            },
            style = MaterialTheme.typography.headlineSmall,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            when (current) {
                GateStep.Start -> t("auth.mfaEnrolWhy")
                is GateStep.Enrol -> t("auth.mfaEnrolBody")
                is GateStep.Passkey -> t("auth.mfaPasskeyBody")
                GateStep.Recovery -> t("auth.mfaRecoveryBody")
                else -> t("auth.mfaChallengeBody")
            },
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )

        if (current is GateStep.Enrol) {
            Spacer(Modifier.height(16.dp))
            SecondaryButton(
                onClick = {
                    // The mobile answer to "scan this QR with this phone": a code
                    // shown ON the device that would have to scan it is useless.
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, current.uri.toUri()))
                    }.onFailure {
                        error = noAuthenticator
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            ) { Text(t("auth.mfaOpenAuthenticator")) }
            Spacer(Modifier.height(8.dp))
            Text(
                current.secret,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }

        if (current !is GateStep.Start && current !is GateStep.Passkey) {
            Spacer(Modifier.height(20.dp))
            OutlinedTextField(
                value = code,
                onValueChange = {
                    code = it
                    error = null
                },
                singleLine = true,
                enabled = !busy,
                isError = error != null,
                label = {
                    Text(
                        if (current is GateStep.Recovery) {
                            t("auth.mfaRecoveryLabel")
                        } else {
                            t("auth.mfaCodeLabel")
                        },
                    )
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = if (current is GateStep.Recovery) {
                        KeyboardType.Text
                    } else {
                        KeyboardType.NumberPassword
                    },
                ),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        val message = error
        if (message != null) {
            Spacer(Modifier.height(8.dp))
            Text(
                message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        Spacer(Modifier.height(16.dp))
        Button(
            onClick = {
                when (current) {
                    GateStep.Start -> start()
                    is GateStep.Enrol -> verify(current.factorId)
                    is GateStep.Passkey -> provePasskey(current.factorId)
                    GateStep.Recovery -> recover()
                    else -> verify(null)
                }
            },
            enabled = !busy && (current is GateStep.Start || current is GateStep.Passkey || code.isNotBlank()),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (busy) {
                CircularProgressIndicator(
                    modifier = Modifier.height(18.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.onPrimary,
                )
            } else {
                Text(
                    when (current) {
                        GateStep.Start -> t("shell.mfaSetupAction")
                        is GateStep.Passkey -> t("auth.mfaUsePasskey")
                        GateStep.Recovery -> t("auth.mfaUseThisCode")
                        else -> t("auth.mfaContinue")
                    },
                    textAlign = TextAlign.Center,
                )
            }
        }

        // Only offered to somebody who HAS a factor: recovery codes are issued
        // at enrolment, so a person who has not enrolled has none to burn.
        val others = if (current is GateStep.Start || current is GateStep.Enrol) emptyList() else otherWaysIn(factors, current)
        for (other in others) {
            Spacer(Modifier.height(4.dp))
            SecondaryButton(compact = true, enabled = !busy, onClick = {
                step = other
                code = ""
                error = null
            }) {
                Text(
                    when (other) {
                        is GateStep.Passkey -> t("auth.mfaUsePasskey")
                        GateStep.Challenge ->
                            t(if (current is GateStep.Passkey) "auth.mfaUseCode" else "auth.mfaHaveAuthenticator")
                        else ->
                            t(if (current is GateStep.Passkey) "auth.mfaRecoveryTitle" else "auth.mfaNoAuthenticatorSwitch")
                    },
                )
            }
        }
        // Sign-out stays reachable on every gate in this app (#207): a person
        // who can satisfy neither path must still be able to get out.
        Spacer(Modifier.height(24.dp))
        SecondaryButton(onClick = onSignOut, compact = true) { Text(t("auth.signOut")) }
    }
}
