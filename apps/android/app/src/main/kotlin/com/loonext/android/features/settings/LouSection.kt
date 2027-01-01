package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AiFeatureUsage
import com.loonext.android.core.model.BUSINESS_DESCRIPTION_MAX
import com.loonext.android.core.model.CompanyAiSettings
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberDebouncedTextSave
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** From here a skill shows how much of its month is used, so nobody meets the limit by surprise. */
private const val NEAR_LIMIT_SHARE = 0.8

/** From here the sentence about the business shows how much room is left. */
private const val DESCRIPTION_NEAR_MAX = 240

private class LouRow(val anchor: String, val key: String)

private val LOU_ROWS = listOf(
    LouRow(anchor = "ai-replies", key = "suggest_reply"),
    LouRow(anchor = "ai-catchup", key = "thread_summary"),
    LouRow(anchor = "ai-task", key = "enrich"),
    LouRow(anchor = "ai-voicemail", key = "voicemail_transcript"),
    LouRow(anchor = "ai-intake", key = "voicemail_intake"),
    LouRow(anchor = "ai-wrapup", key = "call_wrapup"),
)

/** Everything Lou does and its switches: the whole of the Lou tab, and Settings, Lou. */
@Composable
internal fun LouSection(graph: AppGraph, companyId: String, role: String?) {
    val canEdit = MemberRole.atLeast(role, MemberRole.ADMIN)
    val locale = LocalAppLocale.current
    var retry by remember(companyId) { mutableIntStateOf(0) }
    val cacheKey = CacheKeys.aiSettings(companyId)
    val state = rememberCacheFirst(graph.storeCache, cacheKey, retry) {
        graph.aiRepo.getAiSettings(companyId)
    }
    val repo = remember(graph) { SettingsRepository(graph.api) }
    val usage = rememberCacheFirst(graph.storeCache, CacheKeys.usage(companyId) + "/$locale", retry) {
        repo.usage(companyId, locale)
    }
    val saves = remember(companyId) { Mutex() }

    fun show(change: (CompanyAiSettings) -> CompanyAiSettings) {
        val shown = graph.storeCache.flowOf<CompanyAiSettings>(cacheKey).value ?: return
        graph.storeCache.put(cacheKey, change(shown))
    }

    /** One at a time, each sending what is on screen, so a quick second tap keeps the first. */
    suspend fun save(description: String? = null) = saves.withLock {
        val shown = graph.storeCache.flowOf<CompanyAiSettings>(cacheKey).value ?: return@withLock
        graph.aiRepo.updateAiSettings(companyId, shown.copy(business_description = description))
    }

    Column {
        Text(
            t("shell.louDescription"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 18.dp, end = 18.dp, top = 4.dp, bottom = 8.dp),
        )
        when (state) {
            is LoadState.Loading -> SettingsSectionSkeleton(cards = 2)
            is LoadState.Failed -> LoadError(
                state.message,
                onRetry = { retry++ },
                modifier = Modifier.padding(vertical = 48.dp),
            )

            is LoadState.Ready -> {
                val settings = state.value
                val description = settings.business_description.orEmpty()
                if (canEdit) {
                    BusinessDescription(graph, companyId, description) { words ->
                        save(words)
                        show { it.copy(business_description = words) }
                    }
                } else if (description.isNotBlank()) {
                    Business { Text(description, style = MaterialTheme.typography.bodyMedium) }
                }
                // Somebody who can't change them sees what is on, without a switch.
                val rows = LOU_ROWS.filter { canEdit || LOU_SKILLS.getValue(it.key).isOn(settings) }
                if (rows.isNotEmpty()) {
                    PaperCard(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                            val month = (usage as? LoadState.Ready)?.value?.ai.orEmpty()
                            rows.forEachIndexed { index, row ->
                                val skill = LOU_SKILLS.getValue(row.key)
                                if (index > 0) RowDivider()
                                SettingsRowAnchor(row.anchor) {
                                    SkillRow(
                                        graph, skill, skill.isOn(settings), month.find { it.key == row.key }, canEdit,
                                    ) { on ->
                                        show { skill.turn(it, on) }
                                        try {
                                            save()
                                        } catch (cause: Exception) {
                                            show { skill.turn(it, !on) }
                                            throw cause
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (!canEdit) {
                    ReadOnlyLine(
                        t("shell.louOwnersOnly"),
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun SkillRow(
    graph: AppGraph,
    skill: LouSkill,
    isOn: Boolean,
    usage: AiFeatureUsage?,
    canEdit: Boolean,
    onTurn: suspend (Boolean) -> Unit,
) {
    val locale = LocalAppLocale.current
    var error by remember { mutableStateOf<String?>(null) }
    val how = t(skill.how, "button" to (skill.button?.let { t(it) } ?: ""))
    if (!canEdit) ItemRow(t(skill.name), detail = plain(how)) else LabeledSwitchRow(
        label = t(skill.name),
        supporting = how,
        checked = isOn,
        onCheckedChange = { next ->
            error = null
            graph.appScope.launch(Dispatchers.Main.immediate) {
                try {
                    onTurn(next)
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                }
            }
        },
        modifier = Modifier.padding(vertical = 6.dp),
    )
    if (isOn && usage != null && usage.cap > 0 && usage.used >= usage.cap * NEAR_LIMIT_SHARE) {
        Text(
            if (usage.used >= usage.cap) {
                t("shell.louLimitReached")
            } else {
                t("shell.louNearLimit", "used" to groupDigits(usage.used, locale), "cap" to groupDigits(usage.cap, locale))
            },
            style = MaterialTheme.typography.bodySmall,
            color = NoteAmber.ink(),
            modifier = Modifier.padding(bottom = 10.dp),
        )
    }
    InlineError(error, Modifier.padding(bottom = 10.dp))
}

@Composable
private fun Business(content: @Composable ColumnScope.() -> Unit) {
    SettingsRowAnchor(anchor = "ai-business") {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(t("shell.louBusinessLabel"), style = MaterialTheme.typography.titleSmall)
            content()
        }
    }
}

/** The one sentence Lou may repeat about the business, saved as it is typed. */
@Composable
private fun BusinessDescription(
    graph: AppGraph,
    companyId: String,
    saved: String,
    onSave: suspend (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val label = t("shell.louBusinessLabel")
    val hint = t("shell.louBusinessHow")
    var draft by remember(companyId) { mutableStateOf(saved) }
    // Null until something is typed, then whether it went through.
    var isSaved by remember { mutableStateOf<Boolean?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val lost = t("contactsTasks.saveFailed")
    val autosave = rememberDebouncedTextSave(
        companyId,
        graph.appScope,
        saved,
        onLost = { graph.taskNotices.tryEmit(TaskNotice(lost)) },
    ) { words, _ ->
        isSaved = false
        try {
            onSave(words)
            error = null
            isSaved = true
            true
        } catch (cause: Exception) {
            isSaved = null
            error = cause.userMessage(locale)
            false
        }
    }
    LaunchedEffect(saved, autosave) {
        if (autosave.acceptServerValue(saved) && saved != draft.trim()) draft = saved
    }

    Business {
        OutlinedTextField(
            value = draft,
            onValueChange = {
                if (it.length > BUSINESS_DESCRIPTION_MAX) return@OutlinedTextField
                draft = it
                isSaved = null
                autosave.schedule(it)
            },
            placeholder = { Text(t("shell.louBusinessPlaceholder")) },
            supportingText = {
                val status = when (isSaved) {
                    false -> t("common.saving")
                    true -> t("common.saved")
                    null -> null
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(listOfNotNull(hint, status).joinToString(" "), Modifier.weight(1f))
                    if (draft.length >= DESCRIPTION_NEAR_MAX) Text("${draft.length} / $BUSINESS_DESCRIPTION_MAX")
                }
            },
            minLines = 2,
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentDescription = label }
                .onFocusChanged { if (!it.isFocused) autosave.flush() },
        )
        InlineError(error)
    }
}
