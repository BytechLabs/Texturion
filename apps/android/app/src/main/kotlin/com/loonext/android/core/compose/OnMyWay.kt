package com.loonext.android.core.compose

import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.time.parseServerTime
import java.time.Duration
import java.time.Instant

import com.loonext.android.core.model.MessageLocale

/**
 * #520 — "on my way, about 20 minutes", sent while walking to the van.
 *
 * A hand-port of `packages/shared/src/on-my-way.ts`, mirrored again in
 * ios/Core/OnMyWay.swift. `on-my-way-parity.test.ts` keeps the sentence the
 * same on all three, because three clients writing their own "on my way" is
 * three products.
 *
 * THE TWO DECISIONS #520 ASKS FOR, MADE:
 *
 * 1. The ETA comes from PRESETS, not typing and not location. Typing is slow
 *    in the one moment this exists to be fast in, and deriving it from
 *    distance would need a location permission for a background-ish purpose —
 *    a privacy ask this product has not made — in exchange for a number the
 *    tech already knows better than a straight line does. They are the one
 *    holding the traffic.
 *
 * 2. It writes NOTHING to the job. The text is evidence of what somebody SAID,
 *    not of where the van is, and a status fed by a message goes stale the
 *    moment the tech is diverted and says so in words instead of tapping
 *    again. The message is in the thread and the thread is attached to the
 *    job; that is the record.
 */
object OnMyWay {
    /**
     * The choices, in minutes.
     *
     * Four, not eight. This is a control somebody uses one-handed with a
     * toolbox in the other, and the difference between 20 and 25 minutes is
     * not a promise anybody can keep — which is why the sentence says "about".
     */
    val PRESETS = listOf(10, 20, 30, 45)

    /**
     * What the customer reads.
     *
     * "About" is doing real work: a tech who says 20 and arrives at 28 has not
     * broken a promise. An exact arrival time is a claim about traffic nobody
     * can make from a van.
     */
    /**
     * The body, per language — a hand-port of the `onMyWay` field in
     * `packages/shared/src/locale.ts`.
     *
     * Here rather than in the string catalogue, and that distinction is the
     * whole point: every other string on this screen is read by the CREW and
     * resolves against the app locale. This one is read by the CUSTOMER and
     * resolves against theirs. Putting it in DomainStrings would have it
     * follow the wrong person's language setting.
     *
     * Fully ASCII, so the GSM-7 constraint the shared file documents is not
     * even in question for this one.
     */
    private val BODIES = mapOf(
        MessageLocale.EN to "On my way - about {minutes} minutes.",
        MessageLocale.FR_CA to "En route - environ {minutes} minutes.",
    )

    /** The body for a customer, given the two locales that decide it. */
    fun bodyFor(contactLocale: String?, companyLocale: String?): String =
        BODIES[MessageLocale.resolve(contactLocale, companyLocale)]
            ?: BODIES.getValue(MessageLocale.EN)

    /**
     * #228 — the template is a parameter, defaulted to the English.
     *
     * The default is right here and nowhere else in this conversion: a caller
     * that has not been taught about the contact's language sends what it
     * always sent, rather than failing. This is the control somebody taps
     * one-handed walking to a van; a translation gap must not become an
     * outage on it.
     */
    fun text(minutes: Int, template: String = BODIES.getValue(MessageLocale.EN)): String =
        template.replace("{minutes}", minutes.toString())

    /** The label on the choice, which is shorter than the sentence it sends. */
    fun presetLabel(minutes: Int): String = "$minutes min"

    /**
     * The last "On my way" from the crew, read from the texts, which are its only
     * record (D245). Null when nobody sent one, when that visit is long over, or once
     * the customer was told that it gets later. A port of
     * `packages/shared/src/on-the-way.ts`, answering the same cases.
     */
    fun onTheWay(texts: List<Message>, now: Instant): OnTheWay? {
        val (text, at, minutes) = texts
            .filter { it.direction == MessageDirection.OUTBOUND && it.status != MessageStatus.FAILED && it.sent_by_user_id != null }
            .mapNotNull { text ->
                val minutes = PRESETS.firstOrNull { said -> BODIES.values.any { text(said, it) in text.body } }
                val at = parseServerTime(text.created_at)
                if (at == null || (minutes == null && RUNS_LATE.none { it in text.body })) null else Triple(text, at, minutes)
            }
            .maxByOrNull { it.second } ?: return null
        if (minutes == null) return null
        val there = at.plus(Duration.ofMinutes(minutes.toLong()))
        val past = Duration.between(there, now)
        if (past > SAID_FOR) return null
        val step = Duration.ofMinutes(5).toMillis()
        return OnTheWay(
            by = text.sent_by_user_id.orEmpty(),
            thereAt = Instant.ofEpochMilli((there.toEpochMilli() + step / 2).floorDiv(step) * step),
            driving = isDriving(there, now),
        )
    }

    /** Whether somebody who said they'd be there at [thereAt] is still on the road. */
    fun isDriving(thereAt: Instant, now: Instant): Boolean = Duration.between(thereAt, now) <= LATE_ARRIVAL

    /** What the text about a visit that runs late always says (D313). */
    private val RUNS_LATE = listOf("is running late, sorry.", "a du retard, toutes nos excuses.")

    /** They said "about", so nobody is late yet, and the visit is still ahead. */
    private val LATE_ARRIVAL = Duration.ofMinutes(15)

    /** Until then it is about this visit; after it, about one that is over. */
    private val SAID_FOR = Duration.ofHours(4)

    /** What the clients call it, in one place. */
    object Copy {
        /** Not "ETA" — that is a word for dispatchers, not for a crew. */
        const val ACTION = "domain.onMyWayAction"

        /**
         * Over the choices. It says that pressing one texts the customer,
         * because somebody expecting a picker would have sent it by accident.
         */
        const val PROMPT = "domain.onMyWayPrompt"
    }
}

/** Who told the customer they are coming, when they said they'd be there, and whether they are still on the road. */
data class OnTheWay(val by: String, val thereAt: Instant, val driving: Boolean)
