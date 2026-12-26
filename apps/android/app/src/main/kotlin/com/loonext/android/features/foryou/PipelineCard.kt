package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.ui.common.plainText

/**
 * #354, D261 — how many of the quotes were won. The page leaves it out when
 * nothing has been quoted, since "0%" would be untrue and discouraging.
 *
 * The line says it all until five quotes have been answered. From then on it opens
 * on the rate, and the 30 days before. Customers somebody only marked as quoted are
 * listed too, because no other list has them. How many quotes have no answer is
 * "Quotes with no answer", and isn't said again here.
 */
@Composable
fun PipelineCard(report: PipelineReportResponse, onOpenConversation: (String) -> Unit) {
    val headline = pipelineHeadline(report, LocalAppLocale.current)
    val before = report.previous_win_rate.takeIf { report.win_rate != null && it != report.win_rate }
    val marked = report.current.open_items.filter { it.id == it.conversation_id }
    val figure = t("inbox.pipelineWonOf", "won" to report.current.won.toString(), "quoted" to report.current.quoted.toString())
    PanelSection(
        t("inbox.pipelineTitle"),
        figure = figure.takeIf { headline == null },
        glance = report.win_rate?.takeIf { headline != null }?.let { plainText("$it%") },
        action = if (headline == null) null else {
            {
                Text(
                    t("inbox.pipelineWindow"),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        opens = headline != null || marked.isNotEmpty(),
    ) {
        if (headline != null) {
            Column(Modifier.padding(16.dp)) {
                Text(headline, style = MaterialTheme.typography.bodyLarge)
                if (before != null) {
                    Text(
                        t("inbox.pipelineBefore", "rate" to before.toString()),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        if (marked.isNotEmpty()) {
            Text(
                t("inbox.pipelineChase"),
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = if (headline == null) 12.dp else 0.dp, bottom = 8.dp),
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
