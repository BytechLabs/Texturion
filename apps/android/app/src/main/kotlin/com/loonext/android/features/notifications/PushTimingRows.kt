package com.loonext.android.features.notifications

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import com.loonext.android.features.settings.SettingSheet
import com.loonext.android.features.settings.SettingsRowAnchor
import com.loonext.android.features.settings.TimeButton
import com.loonext.android.features.settings.plain
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import java.util.TimeZone

/** Two choices that are not a mode the server knows: the list of nine kinds, and push off. */
private const val PER_KIND = "per_kind"
private const val NEVER = "never"

/** The server reads a missing kind as "immediate". */
private fun NotificationPrefs.modeOf(category: String): String =
    delivery[category] ?: OnCall.DELIVERY_IMMEDIATE

/** These preferences with every kind set to what [pick] says, and the times that go with it. */
private fun NotificationPrefs.withModes(pick: (category: String) -> String): NotificationPrefs {
    val modes = OnCall.CATEGORY_KEYS.keys
        .associateWith(pick)
        .filterValues { it != OnCall.DELIVERY_IMMEDIATE }
    return copy(
        push_enabled = true,
        delivery = modes,
        batch_window_minutes = (batch_window_minutes ?: OnCall.DEFAULT_BATCH_WINDOW)
            .takeIf { modes.containsValue(OnCall.DELIVERY_BATCHED) },
        summary_at = summary_at
            ?: OnCall.DEFAULT_SUMMARY_TIME.takeIf { modes.containsValue(OnCall.DELIVERY_SUMMARY) },
    )
}

/**
 * What holds on all of somebody's devices: when notifications arrive, the daily summary and
 * quiet hours. "Never" turns push off everywhere, once [onNever] has asked whoever is on call.
 * The web twin is `apps/web/src/components/settings/push-timing-rows.tsx`.
 */
@Composable
internal fun PushTimingRows(
    prefs: NotificationPrefs,
    onSave: (NotificationPrefs) -> Unit,
    onNever: () -> Unit,
) {
    val modes = OnCall.CATEGORY_KEYS.keys.map(prefs::modeOf).toSet()
    val saved = if (prefs.push_enabled) modes.singleOrNull() ?: PER_KIND else NEVER
    var isChoosing by remember { mutableStateOf(false) }

    SettingsRowAnchor("delivery-modes") {
        ItemRow(
            title = t("domain.deliveryWhen"),
            detail = plain(t(choiceLabelKey(saved))),
            onOpen = { isChoosing = true },
        )
    }
    if (isChoosing) {
        SettingSheet(
            title = t(OnCall.DELIVERY_HEADING_KEY),
            body = plain(t(OnCall.DELIVERY_URGENT_ALWAYS_KEY)).takeIf { prefs.push_enabled },
            onDismiss = { isChoosing = false },
        ) {
            DeliveryChoices(prefs, saved, onSave, onNever = {
                isChoosing = false
                onNever()
            })
        }
    }
    if (!prefs.push_enabled) return

    RowDivider(Modifier.padding(vertical = 4.dp))
    DailySummary(prefs, needed = OnCall.DELIVERY_SUMMARY in modes, onSave)

    RowDivider(Modifier.padding(vertical = 4.dp))
    SettingsRowAnchor("quiet-hours-row") { QuietHours(prefs, onSave) }
}

private fun choiceLabelKey(choice: String): String = when (choice) {
    OnCall.DELIVERY_BATCHED -> "domain.deliveryBatched"
    OnCall.DELIVERY_SUMMARY -> "domain.deliverySummary"
    PER_KIND -> "domain.deliveryPerKind"
    NEVER -> "domain.deliveryNever"
    else -> "domain.deliveryImmediate"
}

/**
 * One answer covers every kind of notification. The nine kinds are listed only for
 * somebody who asks to set them one by one, or already has.
 */
@Composable
private fun DeliveryChoices(
    prefs: NotificationPrefs,
    saved: String,
    onSave: (NotificationPrefs) -> Unit,
    onNever: () -> Unit,
) {
    val each = listOf(OnCall.DELIVERY_IMMEDIATE, OnCall.DELIVERY_BATCHED, OnCall.DELIVERY_SUMMARY)
    var choosingPerKind by remember { mutableStateOf(false) }
    val choice = if (choosingPerKind) PER_KIND else saved
    val batchesSome = prefs.delivery.containsValue(OnCall.DELIVERY_BATCHED)

    ChoiceCards(
        choices = (each + PER_KIND + NEVER).map { Choice(it, t(choiceLabelKey(it)), t("${choiceLabelKey(it)}Detail")) },
        selected = choice,
        onSelect = { next ->
            choosingPerKind = next == PER_KIND
            when {
                next == NEVER -> onNever()
                next != PER_KIND -> onSave(prefs.withModes { next })
                !prefs.push_enabled -> onSave(prefs.copy(push_enabled = true))
            }
        },
    )
    if (choice == PER_KIND) {
        Spacer(Modifier.height(8.dp))
        for ((category, label) in OnCall.categoryLabels(LocalAppLocale.current)) {
            SettingSelectRow(
                label = label,
                options = each.map { SelectOption(it, t(choiceLabelKey(it))) },
                selected = prefs.modeOf(category),
                onSelect = { mode ->
                    onSave(prefs.withModes { if (it == category) mode else prefs.modeOf(it) })
                },
            )
        }
    }
    if (batchesSome && choice != NEVER) {
        RowDivider(Modifier.padding(vertical = 8.dp))
        SettingSelectRow(
            label = t("contactsTasks.deliveryGroupEvery"),
            options = OnCall.BATCH_WINDOW_CHOICES.map {
                SelectOption(it, t("contactsTasks.deliveryMinutes", "minutes" to "$it"))
            },
            selected = prefs.batch_window_minutes ?: OnCall.DEFAULT_BATCH_WINDOW,
            onSelect = { onSave(prefs.copy(batch_window_minutes = it)) },
        )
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
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f).padding(end = 12.dp),
        )
        SelectField(options = options, selected = selected, onSelect = onSelect, label = label)
    }
}
