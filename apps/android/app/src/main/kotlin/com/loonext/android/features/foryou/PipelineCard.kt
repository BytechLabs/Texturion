package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.ui.common.ShareBar
import com.loonext.android.ui.common.ShareSegment
import com.loonext.android.ui.common.plainText
import com.loonext.android.ui.theme.accentMark

/**
 * #354 — the pipeline panel on the home surface.
 *
 * # What this has to achieve
 *
 * #354 calls the win rate "the first honest business metric this product could
 * show an owner". That last word is the design constraint: an owner does not act
 * on a percentage, they act on "three quotes are still waiting on an answer",
 * which is a Monday morning's work.
 *
 * Applying: Meaningful Highlights & Context (the sentence is the headline and
 * the rate is the figure under it, matching the response-time card above it),
 * Chunking (four figures at most), and Loss Aversion (the outstanding quotes are
 * money the crew has not been paid yet).
 *
 * # Absent rather than empty
 *
 * The page leaves the card out when nothing has been quoted. A zero state would tell
 * a crew who have not sent a quote that they have a 0% win rate, which is untrue
 * and discouraging in the same breath. The server is silent below five decided
 * jobs for the same reason: a 100% rate off two quotes is noise presented as an
 * achievement.
 */
@Composable
fun PipelineCard(report: PipelineReportResponse, onOpenConversation: (String) -> Unit) {
    val locale = LocalAppLocale.current
    val rate = report.win_rate
    val delta = if (rate != null && report.previous_win_rate != null) {
        rate - report.previous_win_rate
    } else {
        null
    }

    // Below five decided quotes a rate is noise, and `insight` is the server's
    // own answer to whether it can be called one.
    val showsRate = rate != null && (report.insight != null || report.insight_key != null)
    PanelSection(
        t("inbox.pipelineTitle"),
        glance = plainText(
            if (showsRate) {
                "$rate%"
            } else {
                t("inbox.pipelineWonOf", "won" to report.current.won.toString(), "quoted" to report.current.quoted.toString())
            },
        ),
        action = {
            Text(
                t("inbox.pipelineWindow"),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        },
    ) {
        Column(Modifier.padding(16.dp)) {
            // Below five decided quotes there is no sentence and no rate: the
            // three figures say all there is to say.
            pipelineHeadline(report, locale)?.let { said ->
                Row(Modifier.padding(bottom = 14.dp), verticalAlignment = Alignment.Top) {
                    Text(said, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    if (rate != null) {
                        Spacer(Modifier.width(12.dp))
                        Column(horizontalAlignment = Alignment.End) {
                            Text("$rate%", style = MaterialTheme.typography.headlineSmall)
                            // Silent when there is no previous window: "unchanged" and "we do
                            // not know yet" are different facts and only one is reassuring.
                            if (delta != null && delta != 0) {
                                Text((if (delta > 0) "+" else "") + "$delta pts", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                PipelineFigure(
                    t("inbox.pipelineQuoted"),
                    report.current.quoted,
                    Modifier.weight(1f),
                )
                PipelineFigure(t("inbox.pipelineWon"), report.current.won, Modifier.weight(1f))
                PipelineFigure(
                    t("inbox.pipelineStillOut"),
                    report.current.open,
                    Modifier.weight(1f),
                )
            }

            // #540: what the month is MADE of, under the three figures it
            // describes. A ring was the wrong shape here — it would force won,
            // still-out and gone-quiet into one arc and lose the middle one, the
            // only one anybody can still act on. The remainder is left as bare
            // track on purpose: 5 won and 3 out of 10 quoted means 2 went quiet,
            // and stretching the parts to fill the bar would hide the number
            // worth chasing.
            Spacer(Modifier.height(11.dp))
            ShareBar(
                segments = listOf(
                    ShareSegment(
                        t("inbox.pipelineWon"),
                        report.current.won.toFloat(),
                        accentMark(),
                    ),
                    ShareSegment(
                        t("inbox.pipelineStillOut"),
                        report.current.open.toFloat(),
                        accentMark().copy(alpha = 0.45f),
                    ),
                ),
                total = report.current.quoted.toFloat(),
                label = t(
                    "inbox.pipelineShareAria",
                    "quoted" to report.current.quoted.toString(),
                    "won" to report.current.won.toString(),
                    "open" to report.current.open.toString(),
                ),
            )
        }
        // A quote sent from here is in "Quotes with no answer", with what can be done
        // about it. These are the customers somebody only marked as quoted.
        val marked = report.current.open_items.filter { it.id == it.conversation_id }
        if (marked.isNotEmpty()) {
            Text(
                t("inbox.pipelineChase"),
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp),
                style = MaterialTheme.typography.bodySmall,
            )
            marked.forEach { item ->
                SeeAllRow(item.label?.takeIf { it.isNotBlank() } ?: t("inbox.pipelineOpenConversation")) {
                    onOpenConversation(item.conversation_id)
                }
            }
        }
    }
}

/**
 * The sentence this card leads with, or null while too little is decided to say
 * anything honest. `insight_key` comes first, because the reader's own language
 * answers it (#228). `insight` is English the server composed, for an older server.
 */
internal fun pipelineHeadline(report: PipelineReportResponse, locale: String): String? =
    report.insight_key?.let { AppStrings.translate(locale, it, report.insight_vars ?: emptyMap()) } ?: report.insight

@Composable
private fun PipelineFigure(label: String, value: Int, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(label, style = MaterialTheme.typography.labelSmall)
        Text(
            value.toString(),
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Start,
        )
    }
}
