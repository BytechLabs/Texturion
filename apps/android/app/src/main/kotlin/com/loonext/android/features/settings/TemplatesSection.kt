package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Template
import com.loonext.android.core.time.TimestampBucket
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.core.time.timestampShape
import com.loonext.android.features.compose.MergeFields
import com.loonext.android.features.compose.segmentMeter
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.assertAboveIme
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

/**
 * Templates (parity with apps/web settings/templates): saved replies the crew
 * can send in one tap. The phones could already READ these in the composer's
 * picker but not manage them, so fixing a typo in the reply you send twenty
 * times a day meant finding a laptop. This is the web page's behaviour —
 * create, edit, delete — in the settings section grammar.
 *
 * #461: CURATING the set is admin's now — a template is words the whole crew
 * sends in the business's name, the same class of thing as the away message and
 * the voicemail greeting, both already admin. USING them is untouched: the
 * composer's "/" picker reads the same list and every member still has it.
 * This section no longer appears in a member's settings index at all
 * (it needs `settings.manage`), and the API answers the three write routes
 * with the same axis.
 */

/** Mirrors the API schema (routes/templates.ts): trimmed 1..120 / 1..2000. */
private const val TEMPLATE_NAME_MAX = 120
private const val TEMPLATE_BODY_MAX = 2000

/** Mirrors templates_category_len: a label, not a sentence. */
private const val TEMPLATE_CATEGORY_MAX = 40

@Composable
fun TemplatesSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val repo = remember(scope.graph) { MessagingRepository(scope.graph.api) }
    val canCurate = MemberRole.has(scope.role, Capability.SETTINGS_MANAGE)
    // #228: the list load runs in a LaunchedEffect, so its failure sentence is
    // composed where `t` cannot be called.
    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<List<Template>>>(LoadState.Loading) }
    // Web's dialogOpen/editing pair: `editing == null` inside an open editor is
    // a create, so both flows share one dialog.
    var editorOpen by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Template?>(null) }
    var deleting by remember { mutableStateOf<Template?>(null) }

    // Read fresh on every visit rather than through StoreCache: this screen is
    // the only writer of the list, so a cached paint would only ever be the
    // value the next create/edit/delete invalidates.
    LaunchedEffect(scope.companyId, refreshKey) {
        try {
            state = LoadState.Ready(repo.templates(scope.companyId).data)
        } catch (cause: CancellationException) {
            // On the JVM this IS an Exception: a refreshKey bump cancels the
            // in-flight read, and swallowing it here would paint a load
            // failure over a fetch that is already on its way.
            throw cause
        } catch (cause: Exception) {
            // A failed REFRESH keeps the list on screen (the crew is still
            // reading it); only a failed first load takes the whole section.
            if (state is LoadState.Ready) scope.showMessage(cause.userMessage(locale))
            else state = LoadState.Failed(cause.userMessage(locale))
        }
    }

    Column {
        Text(
            t("settingsMore.templatesIntro"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
        )

        when (val current = state) {
            is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
            is LoadState.Failed -> LoadError(
                current.message,
                onRetry = { refreshKey++ },
                modifier = Modifier.padding(vertical = 48.dp),
            )

            is LoadState.Ready -> {
                val templates = current.value
                SettingsCard(title = t("settingsMore.savedReplies"), anchor = "templates-list") {
                    if (templates.isEmpty()) {
                        ReadOnlyLine(t("settingsMore.noTemplatesYet"))
                    } else {
                        // #274: gathered under whatever headings the crew has
                        // written. A shop that never uses categories sees the
                        // flat list it always had.
                        groupTemplates(templates).forEach { (label, rows) ->
                            if (label != null) {
                                Text(
                                    label,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 10.dp, bottom = 2.dp),
                                )
                            }
                            rows.forEachIndexed { index, template ->
                                if (index > 0) {
                                    HorizontalDivider(
                                        color = MaterialTheme.colorScheme.outlineVariant,
                                    )
                                }
                                val edit = {
                                    editing = template
                                    editorOpen = true
                                }
                                ItemRow(
                                    title = template.name,
                                    detail = plain(MergeFields.nameMergeFields(template.body, locale)),
                                    onOpen = edit.takeIf { canCurate },
                                )
                            }
                        }
                    }
                    if (canCurate) {
                        Spacer(Modifier.height(10.dp))
                        Button(onClick = {
                            editing = null
                            editorOpen = true
                        }) { Text(t("settingsMore.newTemplate")) }
                    }
                }
            }
        }
    }

    if (editorOpen) {
        TemplateEditorDialog(
            scope = scope,
            repo = repo,
            company = company,
            template = editing,
            existingCategories = (state as? LoadState.Ready)?.value
                ?.mapNotNull { it.category?.trim()?.takeIf(String::isNotEmpty) }
                ?.distinct()
                ?.sortedBy(String::lowercase)
                .orEmpty(),
            onDismiss = { editorOpen = false },
            onSaved = {
                editorOpen = false
                refreshKey++
            },
            onDelete = {
                editorOpen = false
                deleting = editing
            },
        )
    }

    // #298: tags live here rather than in a fifteenth settings section.
    // /features/templates-and-tags already pairs them in the product's own
    // vocabulary, so this is a name the crew has seen rather than one
    // invented for a settings row.
    TagsCard(scope, company, onCompanyUpdated)

    deleting?.let { template ->
        DeleteTemplateDialog(
            scope = scope,
            repo = repo,
            template = template,
            onDismiss = { deleting = null },
            onDeleted = {
                deleting = null
                refreshKey++
            },
        )
    }
}

/** "just now" or "8 minutes ago", where a list would say "8m"; null past the first hour. */
internal fun minutesAgoInWords(iso: String, locale: String?, now: Instant = Instant.now()): String? {
    val at = parseServerTime(iso) ?: return null
    val shape = timestampShape(at.toEpochMilli(), now.toEpochMilli(), ZoneId.systemDefault())
    return when {
        shape.bucket == TimestampBucket.NOW -> AppStrings.translate(locale, "thread.agoJustNow")
        shape.bucket != TimestampBucket.MINUTES_AGO -> null
        shape.minutes == 1 -> AppStrings.translate(locale, "thread.agoOneMinute")
        else -> AppStrings.translate(
            locale, "thread.agoMinutes", mapOf("count" to shape.minutes.toString()),
        )
    }
}

/** "Updated 8 minutes ago by Dana". */
@Composable
private fun updatedLine(iso: String, editor: String?): TimedText {
    val locale = LocalAppLocale.current
    val stamp = timedText { time -> time(iso) }
    val inWords = minutesAgoInWords(iso, locale)
    fun say(time: String): String {
        val line = AppStrings.translate(locale, "settingsMore.updatedOn", mapOf("when" to time))
        // Who changed it: one person's edit changes what everyone else says to customers.
        if (editor.isNullOrBlank()) return line
        return AppStrings.translate(
            locale, "settingsMore.updatedBy", mapOf("line" to line, "editor" to editor),
        )
    }
    return TimedText(say(inWords ?: stamp.visible), say(inWords ?: stamp.spoken))
}

/** Create ([template] null) or edit a saved reply — the web dialog's twin. */
@Composable
private fun TemplateEditorDialog(
    scope: SettingsScope,
    repo: MessagingRepository,
    company: CompanyView,
    template: Template?,
    /**
     * #274: the groupings this workspace already uses, offered as chips.
     *
     * Reusing one has to be easier than typing one, or "Quoting" and "quotes"
     * become separate groups — the same sprawl #298 fixed for tags, one level
     * up.
     */
    existingCategories: List<String>,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
    /** Closes this editor and asks about deleting [template]. */
    onDelete: () -> Unit,
) {
    var name by remember(template) { mutableStateOf(template?.name.orEmpty()) }
    var body by remember(template) { mutableStateOf(template?.body.orEmpty()) }
    // #274: the crew's own grouping. Blank is how it is cleared — the API
    // normalises "" to null, so sending it plainly is how a clear travels.
    var category by remember(template) { mutableStateOf(template?.category.orEmpty()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    val trimmedName = name.trim()
    val trimmedBody = body.trim()
    // Exactly the send-time substitution, so what you see is what ships. #274: every
    // token resolved, because an unresolved {address} renders as nothing, which is
    // exactly what a broken token looks like.
    val preview = MergeFields.previewTemplate(
        text = trimmedBody,
        businessName = company.name,
        ourNumberE164 = company.numbers.firstOrNull { it.status == "active" }?.number_e164,
    )
    // Counted on the words that go out: an accent in the business's name more than
    // halves what fits in one part.
    val meter = segmentMeter(preview, locale = locale)

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = {
            Column {
                Text(
                    if (template == null) {
                        t("settingsMore.newTemplate")
                    } else {
                        t("settingsMore.editTemplate")
                    },
                )
                if (template != null) {
                    val updated = updatedLine(template.updated_at, template.updated_by_name)
                    Text(
                        updated.visible,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.spokenAs(updated),
                    )
                }
            }
        },
        text = {
            // #180: the dialog body scrolls so the preview below the fields is
            // never squeezed out on a short viewport. #199: the platform keeps
            // the dialog window above the keyboard; the guard verifies it.
            Column(Modifier.verticalScroll(rememberScrollState()).assertAboveIme("dialog")) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { if (it.length <= TEMPLATE_NAME_MAX) name = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !saving,
                    label = { Text(t("settingsMore.templateName")) },
                    placeholder = { Text(t("settingsMore.templateNameSample")) },
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = body,
                    onValueChange = { if (it.length <= TEMPLATE_BODY_MAX) body = it },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 3,
                    enabled = !saving,
                    label = { Text(t("settingsMore.templateMessage")) },
                    placeholder = { Text(t("settingsMore.templateMessageSample")) },
                    supportingText = if (meter.visible) {
                        { Text(meter.label) }
                    } else {
                        null
                    },
                )
                Spacer(Modifier.height(10.dp))
                // #274: offered rather than imposed. The chips are the
                // categories this workspace has ALREADY used, so reusing one is
                // a tap and inventing one is still a free-text box away — the
                // posture #298 settled for tags, one level up.
                OutlinedTextField(
                    value = category,
                    onValueChange = { if (it.length <= TEMPLATE_CATEGORY_MAX) category = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !saving,
                    label = { Text(t("settingsMore.templateCategory")) },
                )
                // The one already in the field is not offered again under it.
                val offered = existingCategories.filter { it != category.trim() }
                if (offered.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        offered.forEach { existing ->
                            SecondaryButton(
                                onClick = {
                                    haptics.tap()
                                    category = existing
                                },
                                enabled = !saving,
                                compact = true,
                            ) { Text(existing) }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    t("settingsMore.variablesTapToInsert"),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                // #274: seven chips, so they WRAP. A single row would push the
                // last ones off a phone, and a variable you cannot see is a
                // variable that does not exist.
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MergeFields.VARIABLES.forEach { (token, nameKey) ->
                        SecondaryButton(
                            onClick = {
                                haptics.tap()
                                body = appendToken(body, token)
                            },
                            enabled = !saving,
                            compact = true,
                        ) { Text(t(nameKey)) }
                    }
                }
                if (trimmedBody.isNotEmpty()) {
                    PreviewBubble(
                        label = t("settingsMore.previewFor", "name" to SAMPLE_FIRST_NAME),
                        text = preview,
                    )
                }
                InlineError(error)
                if (template != null) {
                    Spacer(Modifier.height(10.dp))
                    SecondaryButton(
                        onClick = onDelete,
                        enabled = !saving,
                        color = MaterialTheme.colorScheme.error,
                        compact = true,
                    ) { Text(t("common.delete")) }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = trimmedName.isNotEmpty() && trimmedBody.isNotEmpty() && !saving,
                onClick = {
                    error = null
                    saving = true
                    coroutines.launch {
                        try {
                            val trimmedCategory = category.trim()
                            if (template == null) {
                                repo.createTemplate(
                                    companyId = scope.companyId,
                                    name = trimmedName,
                                    body = trimmedBody,
                                    category = trimmedCategory,
                                )
                            } else {
                                repo.updateTemplate(
                                    companyId = scope.companyId,
                                    templateId = template.id,
                                    name = trimmedName,
                                    body = trimmedBody,
                                    category = trimmedCategory,
                                )
                            }
                            haptics.confirm()
                            scope.showMessage(
                                AppStrings.translate(
                                    locale,
                                    if (template == null) {
                                        "settingsMore.templateCreated"
                                    } else {
                                        "settingsMore.templateSaved"
                                    },
                                ),
                            )
                            onSaved()
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            saving = false
                        }
                    }
                },
            ) {
                Text(
                    when {
                        saving -> t("common.saving")
                        template == null -> t("settingsMore.createTemplate")
                        else -> t("common.save")
                    },
                )
            }
        },
        dismissButton = {
            SecondaryButton(onClick = onDismiss, enabled = !saving) { Text(t("common.cancel")) }
        },
    )
}

/** Append a {token}, keeping one space between it and whatever came before. */
private fun appendToken(body: String, token: String): String {
    val separator = if (body.isEmpty() || body.endsWith(" ")) "" else " "
    return "$body$separator{$token}"
}

@Composable
private fun DeleteTemplateDialog(
    scope: SettingsScope,
    repo: MessagingRepository,
    template: Template,
    onDismiss: () -> Unit,
    onDeleted: () -> Unit,
) {
    var deleting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    ConfirmDialog(
        title = t("settingsMore.deleteTemplateTitle", "name" to template.name),
        body = t("settingsMore.deleteTemplateBody"),
        confirmLabel = t("common.delete"),
        dismissLabel = t("settingsMore.keepIt"),
        destructive = true,
        pending = deleting,
        error = error,
        onDismiss = onDismiss,
        onConfirm = {
            haptics.reject()
            error = null
            deleting = true
            coroutines.launch {
                try {
                    repo.deleteTemplate(scope.companyId, template.id)
                    scope.showMessage(
                        AppStrings.translate(locale, "settingsMore.templateDeleted"),
                    )
                    onDeleted()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    deleting = false
                }
            }
        },
    )
}

/**
 * #274 — templates in their groups, for the SETTINGS list.
 *
 * The half of "a flat list collapses at thirty" that ordering cannot fix:
 * somebody maintaining templates is looking for a GROUP of them ("all the
 * quoting ones"), and no sort answers that.
 *
 * Ungrouped rows come LAST, under no heading. They are not a category called
 * "Other" — a heading invents a group the crew did not make, and in a workspace
 * that never uses categories it would label every single row.
 *
 * MIRROR of groupTemplates in apps/web settings/templates/grouping.ts.
 */
internal fun groupTemplates(rows: List<Template>): List<Pair<String?, List<Template>>> {
    val byCategory = LinkedHashMap<String, MutableList<Template>>()
    val ungrouped = mutableListOf<Template>()
    for (row in rows) {
        val category = row.category?.trim()
        if (category.isNullOrEmpty()) {
            ungrouped.add(row)
        } else {
            byCategory.getOrPut(category) { mutableListOf() }.add(row)
        }
    }
    val groups = byCategory.entries
        .sortedBy { it.key.lowercase() }
        .map { (label, rows) -> label as String? to rows.toList() }
        .toMutableList()
    if (ungrouped.isNotEmpty()) groups.add(null to ungrouped.toList())
    return groups
}
