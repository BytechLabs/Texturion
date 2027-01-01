package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.ownership.HandoverConfirmation
import com.loonext.android.core.ownership.ProofDemand
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.LocalAskingForCode
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.seconds

/** The server's name for a code that something is deleted with. */
private const val DELETE_RECORDS = "delete_records"

/** Asks for the code the server wants before something that matters. One for the whole app. */
@Composable
fun ProofPrompt(graph: AppGraph, userId: String, content: @Composable () -> Unit) {
    val desk = graph.api.proofs
    val demand by desk.demand.collectAsStateWithLifecycle()
    LifecycleStartEffect(desk) {
        desk.promptShown()
        onStopOrDispose { desk.promptGone() }
    }
    CompositionLocalProvider(LocalAskingForCode provides (demand != null)) { content() }

    val asked = demand ?: return
    if (asked.userId != userId) {
        LaunchedEffect(asked) { desk.answer(asked, given = false) }
        return
    }
    Prompt(graph, asked)
}

@Composable
private fun Prompt(graph: AppGraph, demand: ProofDemand) {
    val repo = remember(graph) { SettingsRepository(graph.api) }
    val scope = rememberCoroutineScope()
    var busy by remember(demand) { mutableStateOf(false) }
    var rejected by remember(demand) { mutableStateOf(false) }
    var resent by remember(demand) { mutableStateOf(false) }
    /** Set while they use a recovery code: the key of what the link back says. */
    var backWords by remember(demand) { mutableStateOf<String?>(null) }
    val session by graph.sessionStore.session.collectAsStateWithLifecycle(null)

    /** False when it failed. The prompt stays, with "Send a new code" on it. */
    suspend fun sendCode(): Boolean =
        try {
            repo.requestHandoverCode(demand.companyId, demand.action)
            true
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            false
        }

    LaunchedEffect(resent) {
        if (!resent) return@LaunchedEffect
        delay(HandoverConfirmation.RESENT_SECONDS.seconds)
        resent = false
    }

    fun whileBusy(work: suspend () -> Unit) {
        busy = true
        rejected = false
        scope.launch {
            work()
            busy = false
        }
    }

    LaunchedEffect(demand) {
        if (demand.kind != HandoverConfirmation.Kind.EMAIL || demand.codeSent) return@LaunchedEffect
        demand.codeSent = true
        sendCode()
    }

    backWords?.let { back ->
        RecoveryCodeDialog(
            repo,
            back,
            // Two-factor is off now, so the request that goes out again asks for the emailed code.
            onRecovered = {
                graph.storeCache.flowOf<MfaState>(CacheKeys.mfa(demand.userId)).value = MfaState()
                graph.api.proofs.answer(demand, given = true)
            },
            onBack = { backWords = null },
            onDismiss = { graph.api.proofs.answer(demand, given = false) },
        )
        return
    }

    HandoverConfirmDialog(
        graph = graph,
        kind = demand.kind,
        pending = busy,
        rejected = rejected,
        onConfirm = { code ->
            whileBusy {
                try {
                    if (code == null) {
                        // Proved with a passkey already.
                    } else if (HandoverConfirmation.goesToOurApi(demand.kind)) {
                        repo.confirmAction(demand.companyId, demand.action, code.trim())
                    } else {
                        proveFactor(graph, repo, code)
                    }
                    graph.api.proofs.answer(demand, given = true)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (_: Exception) {
                    rejected = true
                    resent = false
                }
            }
        },
        onResend = { whileBusy { resent = sendCode() } },
        onDismiss = { graph.api.proofs.answer(demand, given = false) },
        resent = resent,
        deletes = demand.action == DELETE_RECORDS,
        email = session?.email?.ifBlank { null },
        onNoFactor = { back ->
            rejected = false
            backWords = back
        },
    )
}

/** For somebody asked for an authenticator they no longer have. Turns two-factor off. */
@Composable
private fun RecoveryCodeDialog(
    repo: SettingsRepository,
    /** The key of what the link back to the question says. */
    back: String,
    onRecovered: () -> Unit,
    onBack: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val notValid = t("auth.mfaRecoveryRejected")
    val field = remember { FocusRequester() }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { field.requestFocus() }

    fun recover() {
        busy = true
        error = null
        scope.launch {
            try {
                repo.recoverWithCode(code.trim())
                onRecovered()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: ApiException) {
                val isOurs = cause.code == ApiErrorCode.NETWORK || cause.code == ApiErrorCode.RATE_LIMITED
                error = if (isOurs) cause.userMessage(locale) else notValid
            } finally {
                busy = false
            }
        }
    }

    ConfirmDialog(
        title = t("auth.mfaRecoveryTitle"),
        body = t("auth.mfaRecoveryBody"),
        confirmLabel = t("auth.mfaUseThisCode"),
        confirmEnabled = code.isNotBlank(),
        pending = busy,
        onDismiss = onDismiss,
        onConfirm = ::recover,
        extraContent = {
            OutlinedTextField(
                value = code,
                onValueChange = {
                    code = it
                    error = null
                },
                modifier = Modifier.fillMaxWidth().padding(top = 10.dp).focusRequester(field),
                singleLine = true,
                enabled = !busy,
                isError = error != null,
                label = { Text(t("auth.mfaRecoveryLabel")) },
            )
            InlineError(error, Modifier.announcesChanges())
            LinkButton(onClick = onBack, enabled = !busy) { Text(t(back)) }
        },
    )
}
