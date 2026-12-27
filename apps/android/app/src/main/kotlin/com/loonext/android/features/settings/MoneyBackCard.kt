package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.MoneyBack
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

@Composable
internal fun MoneyBackAsked(at: String) {
    val date = TimestampFormat.longDate(at, LocalAppLocale.current).orEmpty()
    Text(t("settings.moneyBackAsked", "date" to date), style = MaterialTheme.typography.bodyMedium)
}

/** The 30-day guarantee, where the plan is cancelled. Below that card, so leaving never moves. */
@Composable
internal fun MoneyBackCard(
    scope: SettingsScope,
    moneyBack: MoneyBack,
    onAsked: (MoneyBack) -> Unit,
) {
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var confirming by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    SettingsCard(title = t("settings.moneyBackTitle"), anchor = "money-back") {
        moneyBack.asked_at?.let {
            MoneyBackAsked(it)
            return@SettingsCard
        }
        Text(
            t("settings.moneyBackOffer", "date" to TimestampFormat.longDate(moneyBack.until, locale).orEmpty()),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(10.dp))
        SecondaryButton(onClick = { confirming = true }) { Text(t("settings.moneyBackAction")) }
    }

    if (confirming) {
        ConfirmDialog(
            title = t("settings.moneyBackConfirmTitle"),
            body = t("settings.moneyBackConfirmBody"),
            confirmLabel = t("settings.moneyBackAction"),
            dismissLabel = t("thread.notNow"),
            pending = pending,
            error = error,
            onDismiss = {
                confirming = false
                error = null
            },
            onConfirm = {
                pending = true
                error = null
                coroutines.launch {
                    try {
                        val answer = scope.repo.askMoneyBack(scope.companyId).money_back
                        confirming = false
                        onAsked(answer)
                    } catch (cause: Exception) {
                        error = cause.userMessage(locale)
                    } finally {
                        pending = false
                    }
                }
            },
        )
    }
}
