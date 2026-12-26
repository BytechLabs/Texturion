package com.loonext.android.features.foryou

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.ui.common.plainText

/**
 * #301: where this month's new customers came from. How many are unknown is a
 * row in the same list and on the same scale as the sources, never a footnote: a
 * ranking built on a third of the customers can be reordered by the other two
 * thirds. While most are unknown no source is named as the answer, and one line
 * leads to the fix. A hand-port of the website's `lead-sources-card.tsx`.
 */
@Composable
fun LeadSourcesCard(
    report: LeadSourceReport,
    /** Where a number is given its source. Required, so nobody ships a dead row (#503). */
    onSetUpSources: () -> Unit,
) {
    val rows = visibleRows(report, LocalAppLocale.current)
    // The server decides when too few are known to say which source leads.
    val mostlyUnknown = report.note != null
    PanelSection(
        t("inbox.leadSourcesTitle"),
        glance = rows.firstOrNull()?.takeUnless { mostlyUnknown }?.let { plainText(it.first) },
        action = {
            if (rows.isNotEmpty()) {
                Text(
                    t("inbox.pipelineWindow"),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
    ) {
        if (rows.isEmpty()) {
            // Nothing set up and no customers from the website: one sentence about how to
            // start says more than a table whose only row is a reproach.
            Text(
                t("inbox.leadSourcesNoneSetUp"),
                modifier = Modifier.padding(16.dp),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            SeeAllRow(t("inbox.leadSourcesSetOneUp"), onSetUpSources)
            return@PanelSection
        }
        val max = (rows.map { it.second } + report.unknown + 1).max()
        Column(Modifier.padding(16.dp)) {
            rows.forEach { (name, total) -> SourceRow(name, total, max, muted = false) }
            if (report.unknown > 0) SourceRow(t("inbox.leadSourcesUnknown"), report.unknown, max, muted = true)
        }
        if (mostlyUnknown) SeeAllRow(t("inbox.leadSourcesCover"), onSetUpSources)
    }
}

/** Nobody new got in touch this month: nothing to say, so no panel. */
internal val LeadSourceReport.hasCustomers: Boolean
    get() = total > 0

@Composable
private fun SourceRow(name: String, total: Int, max: Int, muted: Boolean) {
    /**
     * #238 — at a large font setting the BAR gives way, not the words.
     *
     * The row carries three things and they are not equal. The name says which
     * channel and the number says how much; the bar restates the number as a
     * length, for people who read a shape faster than a figure. When the
     * reader's setting means all three cannot fit, keeping the decoration and
     * truncating the label to "Yo..." tells them a proportion about a source
     * they can no longer identify — which is worse than no row.
     *
     * 1.5 is where the 200% screenshot showed the names failing, and it is
     * comfortably above the scales people use for ordinary comfort, so nobody
     * loses the bar for turning text up a notch.
     *
     * *Applying: Zen of Clarity — when the space runs out, the decorative
     * element goes first.*
     */
    val roomy = LocalDensity.current.fontScale < 1.5f
    Row(
        Modifier.fillMaxWidth().padding(vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            name,
            // #238: WEIGHTED, not a fixed 104dp. At the OS's 200% font setting
            // a fixed column cannot hold the words it was measured for, and
            // "Your website" rendered as "Your ..." — the reader is told which
            // channel earned the most work and cannot read its name. A share of
            // the row grows with the text instead. *Applying: Relationship
            // Strength — the label and its bar are one thing, so they divide
            // the row rather than one starving the other.*
            // The ORIGINAL 104dp at ordinary sizes, untouched: it held "Word
            // of mouth" and "Don't know" in full, and a weight I tried instead
            // was narrower and truncated both. A fix for the largest setting
            // has no business making the common one worse — checked by looking
            // at both pictures, which is the only way that shows up.
            modifier = if (roomy) Modifier.width(104.dp) else Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodyMedium,
            color = if (muted) {
                MaterialTheme.colorScheme.onSurfaceVariant
            } else {
                MaterialTheme.colorScheme.onSurface
            },
        )
        Spacer(Modifier.width(10.dp))
        if (roomy) {
        Box(
            Modifier
                .weight(1f)
                .height(6.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        ) {
            Box(
                Modifier
                    .fillMaxWidth(total.toFloat() / max.toFloat())
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(
                        if (muted) {
                            MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f)
                        } else {
                            MaterialTheme.colorScheme.primary.copy(alpha = 0.7f)
                        },
                    ),
            )
        }
        }
        Spacer(Modifier.width(10.dp))
        Text(
            total.toString(),
            // #238: never wrapped. At 200% the fixed 28dp was narrower than two
            // digits and "14" broke across two lines as "1" over "4" — the
            // number the row exists to convey, rendered as a different number.
            // A minimum keeps the columns aligned at ordinary sizes; softWrap
            // off means the digits take the room they need rather than folding.
            modifier = Modifier.widthIn(min = 28.dp),
            softWrap = false,
            textAlign = TextAlign.End,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

/** How many sources get their own row before the rest are folded together. */
private const val TOP_N = 4

/**
 * Every channel this window can name, biggest first. The website is one of them
 * (#232), ranked with the rest. Same tie-break as the server's and the website's,
 * so equal counts do not shuffle between a phone and a laptop.
 */
private fun rankedChannels(report: LeadSourceReport, locale: String): List<Pair<String, Int>> {
    val site = AppStrings.translate(locale, "inbox.leadSourcesWebsite") to report.widget
    return (report.sources.map { it.name to it.total } + listOf(site).filter { it.second > 0 })
        .sortedWith(compareByDescending<Pair<String, Int>> { it.second }.thenBy { it.first })
}

/** The rows to render: the top few, then everything else as one. */
internal fun visibleRows(report: LeadSourceReport, locale: String): List<Pair<String, Int>> {
    val ranked = rankedChannels(report, locale)
    val rest = ranked.drop(TOP_N)
    if (rest.isEmpty()) return ranked
    val label = AppStrings.translate(locale, "inbox.leadSourcesMore", mapOf("count" to rest.size.toString()))
    return ranked.take(TOP_N) + (label to rest.sumOf { it.second })
}
