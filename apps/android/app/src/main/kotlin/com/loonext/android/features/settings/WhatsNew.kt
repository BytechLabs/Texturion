package com.loonext.android.features.settings

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import java.time.LocalDate

/**
 * #321 — what shipped, in the app.
 *
 * # A hand port of `packages/shared/src/whats-new.ts`
 *
 * The entries and the marker rule are shared because three clients show them,
 * and a badge that lights on one client and not another is worse than no badge.
 * `WhatsNewPortTest` pins the rule; the entries are checked by eye against the
 * TypeScript because prose cannot be asserted.
 *
 * # The two rules that make the marker worth having
 *
 * It does NOT light for a workspace that just arrived. Somebody who signed up
 * today has no memory of missing anything, and a badge advertising six months
 * of changes is one they learn to ignore immediately.
 *
 * The seen-stamp happens when the section OPENS, not when the app launches.
 * Stamping on launch would clear the marker for somebody who never looked,
 * which is the one way to make the feature actively misleading.
 */

data class WhatsNewEntry(
    /** ISO date the change reached customers. */
    val date: String,
    /**
     * #228: the CATALOGUE KEYS, not the words.
     *
     * The list is a top-level `val` built at class-init, before anybody has a
     * locale, so an entry that stored its own sentence could only ever store
     * one language's. Everything that reads these — the marker, the tests —
     * works on the date and on identity, never on the prose.
     */
    val title: String,
    val body: String,
)

/**
 * Newest first, generated from packages/shared/whats-new.json (#756).
 *
 * No `href`: the phone's settings detail cannot deep-link into a tab without a
 * router this screen does not have, and a link that goes nowhere is worse than
 * a sentence that tells you where to look. The web page carries the links.
 */
val WHATS_NEW: List<WhatsNewEntry> = WHATS_NEW_ENTRIES

/** The newest entry's date, which is what the marker compares against. */
fun latestWhatsNewDate(entries: List<WhatsNewEntry> = WHATS_NEW): String =
    entries.fold("") { newest, entry -> if (entry.date > newest) entry.date else newest }

/**
 * Is there something this member has not seen?
 *
 * `lastSeen` is null until they open the section. The fallback is when the
 * WORKSPACE arrived, and where neither is known the answer is NO — a wrong
 * badge costs trust in every later one.
 */
fun hasUnseenWhatsNew(
    lastSeen: String?,
    joinedAt: String?,
    entries: List<WhatsNewEntry> = WHATS_NEW,
): Boolean {
    val latest = latestWhatsNewDate(entries)
    if (latest.isEmpty()) return false
    val floor = lastSeen ?: joinedAt ?: return false
    return latest > floor.take(10)
}

/** Entries newer than the floor, for the list to mark as new. */
fun unseenEntries(
    lastSeen: String?,
    joinedAt: String?,
    entries: List<WhatsNewEntry> = WHATS_NEW,
): List<WhatsNewEntry> {
    val floor = lastSeen ?: joinedAt ?: return emptyList()
    return entries.filter { it.date > floor.take(10) }
}

private const val PREFS = "loonext.whats-new"
private const val KEY_SEEN = "seen_at"

/** The stored instant, or null when they have never opened it on this device. */
fun readWhatsNewSeen(context: Context): String? {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getString(KEY_SEEN, null)
    // Anything that is not ISO-ish is treated as never seen: a corrupted value
    // must not silently suppress the marker forever.
    return if (raw != null && Regex("^\\d{4}-\\d{2}-\\d{2}").containsMatchIn(raw)) raw else null
}

/** Stamp now. Called when the section opens, never when the app launches. */
fun markWhatsNewSeen(context: Context, now: String) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_SEEN, now)
        .apply()
}

/** What shipped, a day at a time. A day with something they have not seen says so. */
@Composable
fun WhatsNewSection(joinedAt: String?) {
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    // Read before the stamp below, so the days stay marked while they read.
    val seenAtOpen = remember { readWhatsNewSeen(context) }
    val unseenDays = remember(seenAtOpen, joinedAt) {
        unseenEntries(seenAtOpen, joinedAt).map { it.date }.toSet()
    }
    remember {
        markWhatsNewSeen(context, java.time.Instant.now().toString())
        true
    }

    WHATS_NEW.groupBy { it.date }.forEach { (day, entries) ->
        Row(
            Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                TimestampFormat.longDate(LocalDate.parse(day), locale),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.semantics { heading() },
            )
            if (day in unseenDays) StatusPill(t("settingsMore.whatsNewBadge"), PillTone.Positive)
        }
        PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                entries.forEachIndexed { index, entry ->
                    if (index > 0) RowDivider()
                    ItemRow(title = t(entry.title), detail = plain(t(entry.body)), detailLines = Int.MAX_VALUE)
                }
            }
        }
    }
}

/** The dot on the settings row. Two dp of ink, and never anything more. */
@Composable
fun WhatsNewDot(modifier: Modifier = Modifier) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.size(8.dp),
    ) {}
}
