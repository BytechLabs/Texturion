package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.core.ownership.HandoverConfirmation
import com.loonext.android.core.ownership.ProofDemand
import com.loonext.android.ui.common.LocalAskingForCode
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

    HandoverConfirmDialog(
        kind = demand.kind,
        pending = busy,
        rejected = rejected,
        onConfirm = { code ->
            whileBusy {
                try {
                    if (HandoverConfirmation.goesToOurApi(demand.kind)) {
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
    )
}
