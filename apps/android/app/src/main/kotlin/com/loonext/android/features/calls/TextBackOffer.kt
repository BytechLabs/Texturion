package com.loonext.android.features.calls

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Message
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.compose.MergeFields
import com.loonext.android.features.settings.MISSED_CALL_TOKENS
import com.loonext.android.features.settings.PreviewBubble
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.defaultMessage
import com.loonext.android.features.settings.rememberMessageWords
import com.loonext.android.features.settings.withPartsOf
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val PREFS = "loonext.text-back-offer-put-away"

private fun readPutAway(context: Context, companyId: String): Boolean =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(companyId, false)

private fun writePutAway(context: Context, companyId: String) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(companyId, true).apply()
}

/**
 * One line on Calls that turns on the text a missed caller gets, showing its words first.
 * [offersTextBack] says who sees it. Put away, it stays away for this company on this phone.
 */
@Composable
internal fun TextBackOffer(
    graph: AppGraph,
    company: CompanyView,
    say: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    var putAway by remember(company.id) { mutableStateOf(readPutAway(context, company.id)) }
    var open by rememberSaveable(company.id) { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    if (putAway) return

    fun turnOn() {
        saving = true
        error = null
        // Outlives the screen, so leaving it right after the press keeps the change.
        graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                val saved = SettingsRepository(graph.api)
                    .updateCompany(company.id, buildJsonObject { put("mctb_enabled", true) })
                val key = CacheKeys.settingsHome(company.id)
                val last = graph.storeCache.flowOf<CompanyView>(key).value ?: company
                graph.storeCache.put(key, saved.withPartsOf(last))
                open = false
                haptics.confirm()
                say(AppStrings.translate(locale, "shell.textBackOn"))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    OfferPill(
        onOpen = {
            haptics.tap()
            error = null
            open = true
        },
        onNotNow = {
            haptics.tap()
            writePutAway(context, company.id)
            putAway = true
        },
        modifier = modifier,
    )
    if (open) {
        val message = defaultMessage(
            company.locale,
            "settings.textBackDefault",
            company.mctb_message,
            company.mctb_effective_message,
        )
        ConfirmDialog(
            title = t("settings.textBackSwitch"),
            body = t("shell.textBackOfferBody"),
            confirmLabel = t("misc.turnOn"),
            onConfirm = ::turnOn,
            onDismiss = { open = false },
            pending = saving,
            error = error,
            extraContent = {
                PreviewBubble(
                    label = t("shell.textBackOfferWords"),
                    text = MergeFields.messageInBox(message, rememberMessageWords(MISSED_CALL_TOKENS, company.name)),
                    // A dialog already has the bubble's usual colour.
                    color = MaterialTheme.colorScheme.surface,
                )
            },
        )
    }
}

/** Drawn 40dp high. Each half still takes a 48dp touch. */
@Composable
private fun OfferPill(onOpen: () -> Unit, onNotNow: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.padding(vertical = 4.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .weight(1f, fill = false)
                    .clickable(onClick = onOpen, role = Role.Button)
                    .heightIn(min = 40.dp)
                    .padding(start = 14.dp, top = 4.dp, bottom = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.AutoMirrored.Outlined.Message, contentDescription = null, modifier = Modifier.size(IconSize.Default))
                // Small enough for the French to stay on one line.
                Text(t("settings.textBackSwitch"), style = MaterialTheme.typography.labelLarge, fontSize = 13.sp)
            }
            Box(
                Modifier.clickable(onClick = onNotNow, role = Role.Button).size(width = 48.dp, height = 40.dp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Outlined.Close,
                    contentDescription = t("thread.notNow"),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        }
    }
}
