package com.loonext.android.features.lou

import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.model.ASK_LOU_EARLIER_MAX
import com.loonext.android.core.model.LouAnswer
import com.loonext.android.core.model.LouExchange
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** One question of this sitting. [result] is null while Lou is still looking. */
internal data class LouTurn(val id: String, val question: String, val result: LouAnswer? = null)

/**
 * The questions asked in this sitting. They live in the store cache and nowhere else, so opening a
 * record and coming back finds the answer still there, and signing out forgets it. A question is
 * asked in the app's own scope: its answer is there when somebody who left the tab returns.
 */
internal class LouTalk(private val graph: AppGraph, private val companyId: String) {
    private val kept = graph.storeCache.flowOf<List<LouTurn>>(CacheKeys.askLou(companyId))
    val turns: StateFlow<List<LouTurn>?> = kept

    fun ask(question: String) = send(LouTurn(UUID.randomUUID().toString(), question))

    fun askAgain(turn: LouTurn) = send(turn.copy(result = null))

    fun clear() {
        kept.value = emptyList()
    }

    private fun send(asked: LouTurn) {
        val before = kept.value.orEmpty()
        kept.value = if (before.any { it.id == asked.id }) before.map { if (it.id == asked.id) asked else it } else before + asked
        val earlier = before.filter { it.id != asked.id }
            .mapNotNull { turn -> turn.result?.answer?.let { LouExchange(turn.question, it) } }
            .takeLast(ASK_LOU_EARLIER_MAX)
        graph.appScope.launch {
            val result = try {
                graph.aiRepo.askLou(companyId, asked.question, earlier)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                LouAnswer(reason = "unavailable")
            }
            kept.update { turns -> turns?.map { if (it.id == asked.id) it.copy(result = result) else it } }
        }
    }
}

/** The one sentence shown instead of an answer. */
internal fun askLouFailureKey(reason: String?): String = when (reason) {
    "disabled" -> "shell.louAskOff"
    "rate_limited" -> "shell.louAskTooFast"
    "over_cap" -> "shell.louLimitReached"
    "subscription_inactive" -> "thread.louPausedForBilling"
    "unusable_output" -> "shell.louAskUnclear"
    else -> "shell.louAskFailed"
}

/** Whether asking the same thing again can end differently. */
internal fun canAskAgain(reason: String?): Boolean = reason in setOf("model_error", "unavailable", "rate_limited")
