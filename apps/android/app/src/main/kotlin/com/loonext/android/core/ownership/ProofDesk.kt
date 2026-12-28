package com.loonext.android.core.ownership

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.atomic.AtomicInteger

/** What the server wants proved before it does something. */
class ProofDemand(
    val kind: HandoverConfirmation.Kind,
    /** The server's own name for what is being proved. */
    val action: String,
    val companyId: String,
    val userId: String,
) {
    /** The email goes out once, also when the prompt is drawn again. */
    @Volatile var codeSent: Boolean = false
    internal val answer = CompletableDeferred<Boolean>()
}

/**
 * What happens between "that needs proof" and the request going out again.
 *
 * The server asks for a code before it deletes for good or lets somebody in as an admin, and
 * once somebody deletes a lot in an hour. Any screen can meet it, so no screen handles it: the
 * API client stops here, `ProofPrompt` asks, and the same request is sent once more.
 */
class ProofDesk(
    /** Outlives the screen: somebody reading the email may come back to a locked app. */
    private val scope: CoroutineScope,
) {
    private val prompts = AtomicInteger()
    private val waiting = MutableStateFlow<ProofDemand?>(null)
    val demand: StateFlow<ProofDemand?> = waiting

    /** Runs the question and the second request where leaving the screen can't stop them. */
    suspend fun <T> outlastingTheScreen(work: suspend () -> T): T = scope.async { work() }.await()

    /**
     * True once proof was given, false when the person closed the prompt, null when nothing on
     * the screen can ask. Several requests refused at once share one question.
     */
    suspend fun ask(wanted: ProofDemand): Boolean? {
        if (prompts.get() == 0) return null
        while (true) {
            val current = waiting.value
            if (current != null) return current.answer.await()
            if (waiting.compareAndSet(null, wanted)) return wanted.answer.await()
        }
    }

    fun answer(demand: ProofDemand, given: Boolean) {
        waiting.compareAndSet(demand, null)
        demand.answer.complete(given)
    }

    /** For the prompt: it can ask from here on. */
    fun promptShown() { prompts.incrementAndGet() }

    fun promptGone() { prompts.decrementAndGet() }
}
