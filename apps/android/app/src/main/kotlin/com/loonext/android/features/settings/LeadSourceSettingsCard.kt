package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.LeadSource
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.AddChip
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

const val LEAD_SOURCES_ANCHOR = "lead-sources"

private val SUGGESTIONS = listOf(
    "settings.leadSourceTruck",
    "settings.leadSourceYardSign",
    "settings.leadSourceGoogle",
    "settings.leadSourceFacebook",
    "settings.leadSourceWordOfMouth",
)

/** The sources with [numberId] moved to [sourceId], or off every source when that is null. */
internal fun List<LeadSource>.withNumberOn(numberId: String, sourceId: String?): List<LeadSource> =
    map { source ->
        val others = source.number_ids - numberId
        source.copy(number_ids = if (source.id == sourceId) others + numberId else others)
    }

/** The workspace's sources, which the numbers and the list of sources both show and change. */
@Stable
class LeadSourceList(
    private val scope: SettingsScope,
    private val coroutines: CoroutineScope,
    private val locale: String,
) {
    private val repo = MessagingRepository(scope.graph.api)

    /** Null until they have loaded. */
    var all by mutableStateOf<List<LeadSource>?>(null)
        private set

    val active get() = all.orEmpty().filter { it.archived_at == null }

    /** The only number carries every customer, so a source on it says nothing about any of them. */
    fun asksAboutNumbers(count: Int): Boolean =
        all?.let { rows -> count > 1 || rows.any { it.number_ids.isNotEmpty() } } == true

    suspend fun load() {
        all = repo.leadSources(scope.companyId)
    }

    /** Adds a source, and puts [numberId] on it when there is one. */
    suspend fun add(name: String, numberId: String? = null) {
        val added = repo.createLeadSource(scope.companyId, name)
        if (numberId != null) setNumberSource(numberId, added.id)
        load()
    }

    suspend fun rename(id: String, name: String) {
        repo.renameLeadSource(scope.companyId, id, name)
        load()
    }

    fun setArchived(id: String, isArchived: Boolean) =
        save {
            repo.setLeadSourceArchived(scope.companyId, id, isArchived)
            load()
        }

    /** Puts a number on a source, or on none. */
    fun putNumberOn(numberId: String, sourceId: String?) = save {
        all = all.orEmpty().withNumberOn(numberId, sourceId)
        setNumberSource(numberId, sourceId)
        load()
    }

    private suspend fun setNumberSource(numberId: String, sourceId: String?) {
        scope.repo.setNumberIdentity(
            scope.companyId,
            numberId,
            buildJsonObject { put("lead_source_id", sourceId) },
        )
    }

    /** Runs [change], and puts the list back and says why when it fails. */
    fun save(change: suspend () -> Unit) {
        val before = all
        coroutines.launch {
            say {
                try {
                    change()
                } catch (cause: Exception) {
                    all = before
                    throw cause
                }
            }
        }
    }

    suspend fun say(work: suspend () -> Unit) {
        try {
            work()
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            scope.showMessage(cause.userMessage(locale))
        }
    }
}

/** The sources, or null for somebody who can't change them. */
@Composable
internal fun rememberLeadSources(scope: SettingsScope): LeadSourceList? {
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    if (!MemberRole.has(scope.role, Capability.SETTINGS_MANAGE)) return null
    val sources = remember(scope.companyId, locale) { LeadSourceList(scope, coroutines, locale) }
    LaunchedEffect(sources) { sources.say { sources.load() } }
    return sources
}

/**
 * The list of places customers come from, behind one row. Which number is on which is
 * chosen on the number itself ([NumberSourceSheet]).
 */
@Composable
internal fun LeadSourceSettingsCard(sources: LeadSourceList) {
    if (sources.all == null) return
    var isOpen by remember { mutableStateOf(false) }
    PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        SettingsRowAnchor(LEAD_SOURCES_ANCHOR) {
            ItemRow(
                t("settings.leadSourcesTitle"),
                Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                detail = plain(
                    sources.active.joinToString { it.name }.ifEmpty { t("settings.leadSourcesEmpty") },
                ),
                onOpen = { isOpen = true },
            )
        }
    }
    if (isOpen) SourcesSheet(sources, onDismiss = { isOpen = false })
}

/** The list, or what can be done with the source pressed in it. */
@Composable
private fun SourcesSheet(sources: LeadSourceList, onDismiss: () -> Unit) {
    var opened by remember { mutableStateOf<LeadSource?>(null) }
    val source = opened
    if (source != null) {
        SettingSheet(title = source.name, onDismiss = onDismiss) {
            SourceActions(sources, source, onDone = { opened = null })
        }
        return
    }
    val rows = @Composable { shown: List<LeadSource> ->
        shown.forEachIndexed { index, row ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ItemRow(row.name, onOpen = { opened = row })
        }
    }
    SettingSheet(title = t("settings.leadSourcesTitle"), onDismiss = onDismiss) {
        rows(sources.active)
        AddSource(
            taken = sources.all.orEmpty(),
            onAdd = { sources.add(it) },
            onAddSuggestion = { name -> sources.save { sources.add(name) } },
        )
        val archived = sources.all.orEmpty().filter { it.archived_at != null }
        if (archived.isNotEmpty()) ArchivedSources(archived.size) { rows(archived) }
    }
}

@Composable
private fun SourceActions(sources: LeadSourceList, source: LeadSource, onDone: () -> Unit) {
    var isRenaming by remember { mutableStateOf(false) }
    if (isRenaming) {
        LeadSourceNameForm(
            submitLabel = t("common.save"),
            initialName = source.name,
            onSubmit = { sources.rename(source.id, it) },
            onClose = onDone,
        )
        return
    }
    val isArchived = source.archived_at != null
    if (!isArchived) {
        ItemRow(t("settings.leadSourceRenameAction"), onOpen = { isRenaming = true })
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
    ItemRow(
        t(if (isArchived) "settings.leadSourceRestoreAction" else "settings.leadSourceArchiveAction"),
        onOpen = {
            sources.setArchived(source.id, !isArchived)
            onDone()
        },
    )
}

/** Where one number's customers come from. A choice is saved as it is made. */
@Composable
internal fun NumberSourceSheet(
    numberId: String,
    sources: LeadSourceList,
    onChosen: () -> Unit,
    onDismiss: () -> Unit,
) {
    val active = sources.active
    SettingSheet(
        title = t("settings.numberSourceTitle"),
        body = plain(t("settings.numberSourceNote")),
        onDismiss = onDismiss,
    ) {
        if (active.isNotEmpty()) {
            ChoiceCards(
                choices = active.map { Choice<String?>(it.id, it.name) } +
                    Choice(null, t("settings.leadSourceNotTracked")),
                selected = active.sourceOf(numberId)?.id,
                onSelect = { sourceId ->
                    sources.putNumberOn(numberId, sourceId)
                    onChosen()
                },
            )
        }
        AddSource(
            taken = sources.all.orEmpty(),
            suggests = active.isEmpty(),
            onAdd = {
                sources.add(it, numberId)
                onChosen()
            },
            onAddSuggestion = { name ->
                sources.save { sources.add(name, numberId) }
                onChosen()
            },
        )
    }
}

internal fun List<LeadSource>.sourceOf(numberId: String): LeadSource? = firstOrNull { numberId in it.number_ids }

/** The usual places are one press each; anything else is typed. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AddSource(
    /** Whose names aren't suggested again. */
    taken: List<LeadSource>,
    suggests: Boolean = true,
    onAdd: suspend (String) -> Unit,
    onAddSuggestion: (String) -> Unit,
) {
    var isTyping by remember { mutableStateOf(false) }
    if (isTyping) {
        LeadSourceNameForm(
            submitLabel = t("settings.addAction"),
            onSubmit = onAdd,
            onClose = { isTyping = false },
        )
        return
    }
    val suggestions = SUGGESTIONS.filter { suggests }.map { t(it) }
        .filter { name -> taken.none { it.name.equals(name, ignoreCase = true) } }
    FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        suggestions.forEach { name -> AddChip(name, onClick = { onAddSuggestion(name) }) }
        AddChip(
            t(if (suggestions.isEmpty()) "thread.addLeadSource" else "settings.leadSourceOther"),
            onClick = { isTyping = true },
        )
    }
}

@Composable
private fun ColumnScope.ArchivedSources(count: Int, rows: @Composable () -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    SecondaryButton(onClick = { isOpen = !isOpen }, compact = true) {
        Text(t("settings.leadSourcesArchived", "count" to count.toString()))
        Icon(
            if (isOpen) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
            contentDescription = null,
            modifier = Modifier.size(IconSize.Default),
        )
    }
    if (isOpen) rows()
}
