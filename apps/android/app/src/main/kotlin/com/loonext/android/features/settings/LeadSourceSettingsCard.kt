package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.LeadSource
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.AddChip
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

const val LEAD_SOURCES_ANCHOR = "lead-sources"

private const val RENAME = "rename"
private const val ARCHIVE = "archive"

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

/**
 * Where customers come from. A source on a number counts every call and text to it, so the
 * numbers come first; the list itself is only named and tidied.
 */
@Composable
fun LeadSourceSettingsCard(scope: SettingsScope, numbers: List<PhoneNumberSummary>) {
    val repo = remember(scope.graph) { MessagingRepository(scope.graph.api) }
    val canEdit = MemberRole.has(scope.role, Capability.SETTINGS_MANAGE)
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    var sources by remember(scope.companyId) { mutableStateOf<List<LeadSource>?>(null) }

    suspend fun load() {
        sources = repo.leadSources(scope.companyId)
    }

    /** Runs [change] and reads the list again, saying why when it fails. */
    fun save(change: suspend () -> Unit) {
        val before = sources
        coroutines.launch {
            try {
                change()
                load()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                sources = before
                scope.showMessage(cause.userMessage(locale))
            }
        }
    }

    LaunchedEffect(scope.companyId) {
        try {
            load()
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            scope.showMessage(cause.userMessage(locale))
        }
    }

    val rows = sources ?: return
    if (rows.isEmpty() && !canEdit) return
    val (active, archived) = rows.partition { it.archived_at == null }
    val lines = numbers.filter { it.status == NumberStatus.ACTIVE }
    // One number carries every customer, so a source on it says nothing about any of them.
    val isTracking = rows.any { it.number_ids.isNotEmpty() }
    val showsNumbers = canEdit && active.isNotEmpty() && (lines.size > 1 || isTracking)

    SettingsCard(
        title = t("settings.leadSourcesTitle"),
        description = when {
            rows.isEmpty() -> t("settings.leadSourcesEmpty")
            showsNumbers -> t("settings.leadSourcesDescription")
            else -> null
        },
        anchor = LEAD_SOURCES_ANCHOR,
    ) {
        if (showsNumbers) {
            lines.forEach { number ->
                NumberSource(number, active) { sourceId ->
                    save {
                        sources = rows.withNumberOn(number.id, sourceId)
                        scope.repo.setNumberIdentity(
                            scope.companyId,
                            number.id,
                            buildJsonObject { put("lead_source_id", sourceId) },
                        )
                    }
                }
            }
        }
        active.forEach { source ->
            SourceRow(
                source = source,
                canEdit = canEdit,
                onRename = { name ->
                    repo.renameLeadSource(scope.companyId, source.id, name)
                    load()
                },
                onArchive = { save { repo.setLeadSourceArchived(scope.companyId, source.id, true) } },
            )
        }
        if (canEdit) {
            AddSource(
                taken = rows,
                onAdd = { name ->
                    repo.createLeadSource(scope.companyId, name)
                    load()
                },
                onAddSuggestion = { name -> save { repo.createLeadSource(scope.companyId, name) } },
            )
            if (archived.isNotEmpty()) {
                ArchivedSources(archived) { source ->
                    save { repo.setLeadSourceArchived(scope.companyId, source.id, false) }
                }
            }
        }
    }
}

@Composable
private fun NumberSource(
    number: PhoneNumberSummary,
    sources: List<LeadSource>,
    onChoose: (String?) -> Unit,
) {
    val notTracked = SelectOption<String?>(null, t("settings.leadSourceNotTracked"))
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).copyPhoneNumberOnHold(number.number_e164)) {
            number.label?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
            Text(
                formatPhone(number.number_e164),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        SelectField(
            options = listOf(notTracked) + sources.map { SelectOption<String?>(it.id, it.name) },
            selected = sources.firstOrNull { number.id in it.number_ids }?.id,
            onSelect = onChoose,
        )
    }
}

@Composable
private fun SourceRow(
    source: LeadSource,
    canEdit: Boolean,
    onRename: suspend (String) -> Unit,
    onArchive: () -> Unit,
) {
    var isRenaming by remember(source.id) { mutableStateOf(false) }
    var isMenuOpen by remember { mutableStateOf(false) }

    if (isRenaming) {
        LeadSourceNameForm(
            submitLabel = t("common.save"),
            initialName = source.name,
            onSubmit = onRename,
            onClose = { isRenaming = false },
        )
        return
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            source.name,
            style = MaterialTheme.typography.bodyLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (canEdit) {
            Box {
                IconButton(onClick = { isMenuOpen = true }) {
                    Icon(
                        Icons.Outlined.MoreHoriz,
                        contentDescription = t("recordMenu.moreActionsFor", "name" to source.name),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
                RecordMenu(
                    expanded = isMenuOpen,
                    onDismiss = { isMenuOpen = false },
                    actions = listOf(
                        RecordAction(RENAME, "settings.leadSourceRenameAction", ActionGroup.PRIMARY),
                        RecordAction(ARCHIVE, "settings.leadSourceArchiveAction", ActionGroup.PRIMARY),
                    ),
                    onSelect = { action, _ -> if (action == RENAME) isRenaming = true else onArchive() },
                )
            }
        }
    }
}

/** The usual places are one press each; anything else is typed. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AddSource(
    taken: List<LeadSource>,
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
    FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SUGGESTIONS.map { t(it) }
            .filter { name -> taken.none { it.name.equals(name, ignoreCase = true) } }
            .forEach { name -> AddChip(name, onClick = { onAddSuggestion(name) }) }
        AddChip(t("settings.leadSourceOther"), onClick = { isTyping = true })
    }
}

@Composable
private fun ColumnScope.ArchivedSources(archived: List<LeadSource>, onRestore: (LeadSource) -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    LinkButton(onClick = { isOpen = !isOpen }, flush = true) {
        Text(
            t("settings.leadSourcesArchived", "count" to archived.size.toString()),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Icon(
            if (isOpen) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
    if (!isOpen) return
    archived.forEach { source ->
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                source.name,
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            LinkButton(onClick = { onRestore(source) }) { Text(t("settings.leadSourceRestoreAction")) }
        }
    }
}
