package com.loonext.android.features.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AiFeatureUsage
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst

/** From here the count shows its limit, so nobody meets the limit by surprise. */
private const val NEAR_LIMIT_SHARE = 0.8

/** [button] is the label of the button [how] names, read from the button itself. */
private data class LouSkill(val name: String, val how: String, val button: String? = null)

private val LOU_SKILLS = mapOf(
    "suggest_reply" to LouSkill("shell.louReplyName", "shell.louReplyHow", "thread.draftWithLou"),
    "thread_summary" to LouSkill("shell.louCatchUpName", "shell.louCatchUpHow", "recordMenu.catchUp"),
    "enrich" to LouSkill("shell.louTaskName", "shell.louTaskHow"),
    "voicemail_transcript" to LouSkill("shell.louTranscriptName", "shell.louTranscriptHow"),
    "voicemail_intake" to LouSkill("shell.louIntakeName", "shell.louIntakeHow"),
    "call_wrapup" to LouSkill("shell.louWrapupName", "shell.louWrapupHow"),
)

/** What Lou can do, where to press for it, and what it did this month. */
@Composable
internal fun LouOverview(graph: AppGraph, companyId: String, canTurnOn: Boolean, onOpenSettings: () -> Unit) {
    val repo = remember(graph) { SettingsRepository(graph.api) }
    val locale = LocalAppLocale.current
    var retry by remember(companyId) { mutableIntStateOf(0) }
    val usage = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.usage(companyId) + "/$locale",
        refreshKey = retry,
    ) { repo.usage(companyId, locale) }
    Column(
        Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            t("shell.louOverviewDescription"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        when (usage) {
            is LoadState.Loading -> LinearProgressIndicator(Modifier.fillMaxWidth())
            is LoadState.Failed -> LoadError(onRetry = { retry++ }, variant = LoadErrorVariant.Inline)
            is LoadState.Ready -> LouSkills(usage.value.ai, canTurnOn, onOpenSettings)
        }
    }
}

@Composable
internal fun LouSkills(features: List<AiFeatureUsage>, canTurnOn: Boolean, onOpenSettings: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        features.sortedBy { !it.enabled }.forEach { SkillCard(it, canTurnOn, onOpenSettings) }
    }
}

@Composable
private fun SkillCard(feature: AiFeatureUsage, canTurnOn: Boolean, onOpenSettings: () -> Unit) {
    val skill = LOU_SKILLS[feature.key]
    val name = skill?.let { t(it.name) } ?: feature.label.replaceFirstChar { it.uppercase() }
    val nearLimit = feature.enabled && feature.cap > 0 && feature.used >= feature.cap * NEAR_LIMIT_SHARE
    val status = when {
        !feature.enabled -> t("settingsMore.off")
        nearLimit -> t("settingsMore.usedOfCap", "used" to "${feature.used}", "cap" to "${feature.cap}")
        feature.used > 0 -> t("shell.louThisMonth", "count" to "${feature.used}")
        else -> t("shell.louOn")
    }
    PaperCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    name,
                    modifier = Modifier.weight(1f).alignByBaseline().semantics { heading() },
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    status,
                    modifier = Modifier.alignByBaseline(),
                    softWrap = false,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (skill != null) {
                Text(
                    t(skill.how, "button" to (skill.button?.let { t(it) } ?: "")),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (feature.enabled && feature.outcomesRecorded > 0) {
                Text(
                    feature.outcomes.joinToString(" · ") { "${it.count} ${it.label}" },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (nearLimit) {
                Text(
                    t(if (feature.used >= feature.cap) "shell.louLimitReached" else "settingsMore.aiNearLimit"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
            }
            if (!feature.enabled && canTurnOn && skill != null) {
                val label = t("shell.louTurnOnAria", "name" to name)
                SecondaryButton(
                    onClick = onOpenSettings,
                    modifier = Modifier.semantics { contentDescription = label },
                    compact = true,
                ) { Text(t("shell.louTurnOn")) }
            }
        }
    }
}
