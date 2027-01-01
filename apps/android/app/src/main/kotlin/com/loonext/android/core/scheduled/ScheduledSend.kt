package com.loonext.android.core.scheduled

import com.loonext.android.core.i18n.AppStrings
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * #233 — send later, as this phone understands it.
 *
 * A hand-port of packages/shared/src/scheduled-send.ts, mirrored again in
 * apps/ios/Loonext/Core/ScheduledSend.swift. What is shared is the SPEC: which
 * presets exist, the hour they land on, the order, the wording of every reason
 * a message did not go, and which of those reasons will clear on their own.
 *
 * The reasons matter more here than the timing does. `docs/DECISIONS.md` makes
 * disclosure binding — held not dropped, everything held or cancelled told to
 * the owner, time-sensitive work expiring rather than arriving late — and a
 * rule about disclosure is only as good as the sentence doing the disclosing.
 * Three clients writing their own version of "we did not send this" is how one
 * of them ends up saying nothing at all.
 *
 * The calendar arithmetic is deliberately NOT shared, for the same reason
 * `SnoozeTiming` gives: only a real calendar gets DST right. "Tomorrow at 8" on
 * the night the clocks go forward is not "now plus 24 hours", and a hand-rolled
 * offset would be wrong twice a year in a way nobody reports as a bug.
 *
 * Resolved in the DESTINATION's zone rather than the device's, which is the one
 * place this differs from the snooze ladder: a snooze is when YOU want to see
 * something again, and a scheduled text is when THEY read it.
 */
object ScheduledSend {
    /** The hour presets land on. Early enough to be first in the inbox. */
    const val PRESET_HOUR = 8

    /** The longest a scheduled body may be. Mirrors the column check. */
    const val BODY_MAX = 1600

    /** How far out a send may be scheduled. Mirrors the SQL horizon. */
    const val HORIZON_DAYS = 90L

    /** How many live scheduled messages one workspace may hold. Mirrors SQL. */
    const val PER_COMPANY_CAP = 200

    /** ...and one thread, so a conversation cannot become a drip campaign. */
    const val PER_THREAD_CAP = 20

    /** Statuses a scheduled message can be in, mirroring the column's CHECK. */
    val STATUSES = listOf("pending", "held", "sent", "canceled", "expired", "failed")

    /** Still going, as far as anybody knows. */
    fun isLive(status: String): Boolean = status == "pending" || status == "held"

    /**
     * Why a scheduled message did not go, in the words the owner reads.
     *
     * Each is a REASON, not an error. `recipient_opted_out` deliberately offers
     * no remedy, because there is not one — an opt-out can only be lifted by
     * the customer, which is carrier truth rather than our policy.
     */
    val HOLD_REASON_KEYS: Map<String, String> = mapOf(
        "subscription_inactive" to "domain.scheduledHoldSubscriptionInactive",
        // #277: the seasonal hold. A SEPARATE reason from a lapse because the
        // events and the remedies are separate: nothing lapsed, no card needs
        // sorting, and the number is not on any clock. The sentence above used
        // to say "paused" for a lapse; that word belongs to this now, and two
        // reasons both claiming it is the confusion this roster exists to stop.
        "workspace_paused" to "domain.scheduledHoldWorkspacePaused",
        "registration_pending" to "domain.scheduledHoldRegistrationPending",
        "service_unavailable" to "domain.scheduledHoldServiceUnavailable",
        "usage_cap_reached" to "domain.scheduledHoldUsageCap",
        "rate_limited" to "domain.scheduledHoldRateLimit",
        "quiet_hours" to "domain.scheduledHoldQuietHours",
        "opt_out_unresolved" to "domain.scheduledHoldOptOutUnresolved",
        "calendar_unverified" to "domain.scheduledHoldCalendarUnverified",
        "customer_replied" to "domain.scheduledHoldCustomerReplied",
        // D317: a change somebody made would text the customer. It waits for a yes, or lapses.
        "needs_yes" to "domain.scheduledHoldNeedsYes",
        "needs_yes_opted_out" to "domain.scheduledHoldNeedsYesOptedOut",
        "recipient_opted_out" to "domain.scheduledHoldOptedOut",
        "invalid_destination" to "domain.scheduledHoldInvalidDestination",
        "expired" to "domain.scheduledHoldExpired",
        "workspace_closed" to "domain.scheduledHoldWorkspaceClosed",
        // #237: done, deleted, or reminders switched off for that job. One
        // reason for three causes — from the reader's side the actionable fact
        // is identical, and three near-identical sentences is the drift this
        // roster exists to prevent.
        "job_no_longer_scheduled" to "domain.scheduledHoldJobUnscheduled",
        "author_lost_access" to "domain.scheduledHoldAuthorLostAccess",
    )

    /** The roster, in the reader's language. */
    fun holdReasons(locale: String? = null): Map<String, String> =
        HOLD_REASON_KEYS.mapValues { (_, key) -> AppStrings.translate(locale, key) }

    val HOLD_REASONS: Map<String, String> get() = holdReasons()

    /** One hold reason, or empty rather than a crash on a reason we do not know. */
    fun holdReason(reason: String, locale: String? = null): String =
        HOLD_REASON_KEYS[reason]?.let { AppStrings.translate(locale, it) } ?: ""

    /**
     * Does this reason clear on its own?
     *
     * Drives whether the UI offers "we will keep trying" or asks for a
     * decision. A reason wrongly marked recoverable is a message that retries
     * forever against a condition that will never change.
     */
    fun reasonRecovers(reason: String): Boolean = when (reason) {
        // #277: a pause is the most recoverable state in the product. It is a
        // season, and the whole promise is that everything is where it was left
        // when the crew comes back. Marked terminal, pausing would quietly
        // destroy a workspace's scheduled work.
        "subscription_inactive", "workspace_paused", "registration_pending",
        "service_unavailable", "calendar_unverified", "customer_replied",
        "needs_yes", "usage_cap_reached", "rate_limited", "quiet_hours", "opt_out_unresolved",
        "author_lost_access" -> true
        else -> false
    }

    /**
     * The sentences the send-later UI says on every client.
     *
     * [HOLD_REASONS] covers the states where a message did NOT go; this covers
     * the rest of the surface — the picker, the quiet-hours warning, the
     * confirmations. Here for the same reason: three clients writing their own
     * version of "that lands late where they are" is three different products,
     * and the phone is where somebody schedules a text at 9:40pm with the van
     * still running.
     *
     * Whole sentences only. Button labels stay per-platform, because a Compose
     * `LinkButton` and a web dialog footer have different conventions and a
     * shared "Cancel" would be pretending otherwise.
     */
    val COPY_KEYS: Map<String, String> = mapOf(
        "picker_reassurance" to "domain.scheduledPickerReassurance",
        "quiet_hours_choice" to "domain.scheduledQuietHoursChoice",
        "quiet_hours_unknown" to "domain.scheduledQuietHoursUnknown",
        "canceled_confirmation" to "domain.scheduledCancelled",
        "nothing_scheduled" to "domain.scheduledNothingWaiting",
    )

    fun copyLines(locale: String? = null): Map<String, String> =
        COPY_KEYS.mapValues { (_, key) -> AppStrings.translate(locale, key) }

    val COPY: Map<String, String> get() = copyLines()

    /** One line of [COPY_KEYS], or empty rather than a crash on a key typo. */
    fun copy(key: String, locale: String? = null): String =
        COPY_KEYS[key]?.let { AppStrings.translate(locale, it) } ?: ""

    /**
     * Whose clock the sender picked against, said out loud.
     *
     * The same three rungs and the same wording as the thread's "their time"
     * line (`clockProvenance` in MessagingData.kt) — a product that says "from
     * their area code" in one place and something else in another has two
     * vocabularies for one fact.
     */
    fun clockProvenance(source: String, locale: String? = null): String =
        AppStrings.translate(
            locale,
            when (source) {
                "contact" -> "domain.clockTheirTimeContact"
                "area_code" -> "domain.clockTheirTimeAreaCode"
                else -> "domain.clockWorkspaceTime"
            },
        )

    /**
     * #228 — why a held message did not go, in the reader's language.
     *
     * Hand-port of `scheduledHoldText` in packages/shared. The API writes BOTH
     * a catalogue key and the English sentence it has always written, so:
     * translate the key where we have words for it, and otherwise render the
     * stored sentence — which is what a row written before the key existed has.
     *
     * A key with no words resolves to ITSELF (the catalogue fails open), so a
     * self-resolving key counts as absent. Without that check a French reader
     * would see `domain.scheduledHoldExpired` instead of an English sentence,
     * which is the worse of the two.
     */
    fun holdText(
        reasonKey: String?,
        storedEnglish: String?,
        locale: String? = null,
    ): String? {
        if (!reasonKey.isNullOrBlank()) {
            val words = AppStrings.translate(locale, reasonKey)
            if (words.isNotBlank() && words != reasonKey) return words
        }
        return storedEnglish
    }

    /** One offer in the send-later menu. `at` is null for the picker. */
    data class Preset(val id: String, val label: String, val at: Instant?)

    /**
     * The two presets plus the escape hatch.
     *
     * Two, not five: #233 names exactly these, and a preset list long enough to
     * need reading is slower than the picker it was meant to avoid.
     *
     * Computed in the DESTINATION's zone, because "tomorrow 8am" means 8am
     * where the customer is reading it.
     */
    fun presets(now: Instant, zone: ZoneId, locale: String? = null): List<Preset> {
        val here = now.atZone(zone)
        fun say(key: String) = AppStrings.translate(locale, key)
        return listOf(
            Preset("tomorrow", say("domain.scheduledPresetTomorrow"), atHour(here.plusDays(1))),
            Preset("monday", say("domain.scheduledPresetMonday"), atHour(nextMonday(here))),
            Preset("custom", say("domain.scheduledPresetCustom"), null),
        )
    }

    /** The next 8am in that zone. After midnight that is the same day, unlike the "tomorrow" preset. */
    fun nextMorning(now: Instant, zone: ZoneId): Instant {
        val here = now.atZone(zone)
        val today = atHour(here)
        return if (today > now) today else atHour(here.plusDays(1))
    }

    /** That calendar day at PRESET_HOUR, resolved by the zone's own rules. */
    private fun atHour(day: ZonedDateTime): Instant =
        day.withHour(PRESET_HOUR).withMinute(0).withSecond(0).withNano(0).toInstant()

    /**
     * The next Monday, where "next" from a Monday means the following one.
     *
     * Otherwise "Monday 8:00am" chosen on a Monday afternoon is a time that has
     * already passed, and the API refuses it — a preset that cannot be used.
     */
    private fun nextMonday(from: ZonedDateTime): ZonedDateTime {
        var day = from.plusDays(1)
        while (day.dayOfWeek != DayOfWeek.MONDAY) day = day.plusDays(1)
        return day
    }
}
