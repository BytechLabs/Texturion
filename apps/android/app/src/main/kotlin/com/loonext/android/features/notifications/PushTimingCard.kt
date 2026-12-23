package com.loonext.android.features.notifications

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.NotificationPrefs
import com.loonext.android.core.oncall.OnCall
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.SettingsCard
import com.loonext.android.features.settings.TimeButton
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import java.util.TimeZone

/** The fourth choice: not a mode the server knows, but the list of nine kinds. */
private const val PER_KIND = "per_kind"

/** The server reads a missing kind as "immediate". */
private fun NotificationPrefs.modeOf(category: String): String =
    delivery[category] ?: OnCall.DELIVERY_IMMEDIATE

/** These preferences with every kind set to what [pick] says, and the times that go with it. */
private fun NotificationPrefs.withModes(pick: (category: String) -> String): NotificationPrefs {
    val modes = OnCall.CATEGORY_KEYS.keys
        .associateWith(pick)
        .filterValues { it != OnCall.DELIVERY_IMMEDIATE }
    return copy(
        delivery = modes,
        batch_window_minutes = (batch_window_minutes ?: OnCall.DEFAULT_BATCH_WINDOW)
            .takeIf { modes.containsValue(OnCall.DELIVERY_BATCHED) },
        summary_at = summary_at
            ?: OnCall.DEFAULT_SUMMARY_TIME.takeIf { modes.containsValue(OnCall.DELIVERY_SUMMARY) },
    )
}

/**
 * When push notifications arrive: all at once, grouped, or once a day, plus the
 * daily summary and quiet hours.
 *
 * One answer covers every kind of notification. The nine kinds are listed only
 * for somebody who asks to set them one by one, or already has. The web twin is
 * `apps/web/src/components/settings/push-timing-card.tsx`.
 */
@Composable
fun PushTimingCard(prefs: NotificationPrefs, onSave: (NotificationPrefs) -> Unit) {
    val categories = OnCall.categoryLabels(LocalAppLocale.current)
    val modes = categories.keys.map(prefs::modeOf).toSet()
    var choosingPerKind by remember { mutableStateOf(false) }
    val perKind = choosingPerKind || modes.size > 1

    SettingsCard(
        title = t(OnCall.DELIVERY_HEADING_KEY),
        anchor = "delivery-modes",
        description = t(OnCall.DELIVERY_URGENT_ALWAYS_KEY),
    ) {
        ChoiceCards(
            choices = listOf(
                Choice(
                    OnCall.DELIVERY_IMMEDIATE,
                    t("domain.deliveryImmediate"),
                    t("domain.deliveryImmediateDetail"),
                ),
                Choice(
                    OnCall.DELIVERY_BATCHED,
                    t("domain.deliveryBatched"),
                    t("domain.deliveryBatchedDetail"),
                ),
                Choice(
                    OnCall.DELIVERY_SUMMARY,
                    t("domain.deliverySummary"),
                    t("domain.deliverySummaryDetail"),
                ),
                Choice(PER_KIND, t("domain.deliveryPerKind"), t("domain.deliveryPerKindDetail")),
            ),
            selected = if (perKind) PER_KIND else modes.single(),
            onSelect = { choice ->
                choosingPerKind = choice == PER_KIND
                if (choice != PER_KIND) onSave(prefs.withModes { choice })
            },
        )
        if (perKind) {
            for ((category, label) in categories) {
                SettingSelectRow(
                    label = label,
                    options = listOf(
                        SelectOption(OnCall.DELIVERY_IMMEDIATE, t("domain.deliveryImmediate")),
                        SelectOption(OnCall.DELIVERY_BATCHED, t("domain.deliveryBatched")),
                        SelectOption(OnCall.DELIVERY_SUMMARY, t("domain.deliverySummary")),
                    ),
                    selected = prefs.modeOf(category),
                    onSelect = { mode ->
                        onSave(prefs.withModes { if (it == category) mode else prefs.modeOf(it) })
                    },
                )
            }
        }

        if (OnCall.DELIVERY_BATCHED in modes) {
            RowDivider()
            SettingSelectRow(
                label = t("contactsTasks.deliveryGroupEvery"),
                options = OnCall.BATCH_WINDOW_CHOICES.map {
                    SelectOption(it, t("contactsTasks.deliveryMinutes", "minutes" to "$it"))
                },
                selected = prefs.batch_window_minutes ?: OnCall.DEFAULT_BATCH_WINDOW,
                onSelect = { onSave(prefs.copy(batch_window_minutes = it)) },
            )
        }

        RowDivider()
        DailySummary(prefs, needed = OnCall.DELIVERY_SUMMARY in modes, onSave)

        RowDivider()
        QuietHours(prefs, onSave)
    }
}

/** [needed] when notifications are waiting for the summary, so it cannot be switched off. */
@Composable
private fun DailySummary(
    prefs: NotificationPrefs,
    needed: Boolean,
    onSave: (NotificationPrefs) -> Unit,
) {
    val label = t("domain.deliverySummaryLabel")
    if (!needed) {
        LabeledSwitchRow(
            label = label,
            supporting = t("domain.deliverySummaryBody"),
            checked = prefs.summary_at != null,
            onCheckedChange = { on ->
                onSave(prefs.copy(summary_at = OnCall.DEFAULT_SUMMARY_TIME.takeIf { on }))
            },
        )
        if (prefs.summary_at == null) return
    } else {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Text(
            t("domain.deliverySummaryBody"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    TimeButton(
        label = label,
        value = prefs.summary_at ?: OnCall.DEFAULT_SUMMARY_TIME,
        onChange = { onSave(prefs.copy(summary_at = it)) },
    )
}

@Composable
private fun QuietHours(prefs: NotificationPrefs, onSave: (NotificationPrefs) -> Unit) {
    val from = prefs.quiet_from
    val to = prefs.quiet_to
    val on = from != null && to != null
    LabeledSwitchRow(
        label = t(OnCall.QUIET_HEADING_KEY),
        supporting = t(OnCall.QUIET_REASSURANCE_KEY),
        checked = on,
        onCheckedChange = { turnOn ->
            onSave(
                if (turnOn) {
                    prefs.copy(
                        quiet_from = OnCall.QUIET_DEFAULT_FROM,
                        quiet_to = OnCall.QUIET_DEFAULT_TO,
                        // Where this person is, which can differ from the
                        // workspace's time zone.
                        quiet_timezone = TimeZone.getDefault().id,
                    )
                } else {
                    prefs.copy(quiet_from = null, quiet_to = null, quiet_timezone = null)
                },
            )
        },
    )
    if (from == null || to == null) return
    Row(verticalAlignment = Alignment.CenterVertically) {
        TimeButton(
            label = t("domain.quietHoursFrom"),
            value = from,
            onChange = { onSave(prefs.copy(quiet_from = it)) },
        )
        Text(
            t("domain.quietHoursTo"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 8.dp),
        )
        TimeButton(
            label = t("domain.quietHoursUntil"),
            value = to,
            onChange = { onSave(prefs.copy(quiet_to = it)) },
        )
    }
}

@Composable
private fun <T> SettingSelectRow(
    label: String,
    options: List<SelectOption<T>>,
    selected: T,
    onSelect: (T) -> Unit,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f).padding(end = 12.dp),
        )
        SelectField(options = options, selected = selected, onSelect = onSelect, label = label)
    }
}

@Composable
private fun RowDivider() {
    HorizontalDivider(
        Modifier.padding(vertical = 8.dp),
        color = MaterialTheme.colorScheme.outlineVariant,
    )
}
