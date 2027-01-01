package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.contacts.ContactFields
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ContactFieldsResponse
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException

/** The longest name the API accepts. */
private const val FIELD_LABEL_MAX = 80

private const val CHOICES_KIND = "select"

/** What pressing something in the list opened. */
private sealed interface FieldPanel {
    data object New : FieldPanel
    data class Edit(val field: ContactFieldDef) : FieldPanel
    data class Remove(val field: ContactFieldDef) : FieldPanel
}

/** #291: the fields a workspace adds to every contact. A row opens what can be done with one. */
@Composable
fun ContactFieldsCard(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    var state by remember(scope.companyId) { mutableStateOf<LoadState<ContactFieldsResponse>>(LoadState.Loading) }
    var attempt by remember { mutableIntStateOf(0) }
    var panel by remember { mutableStateOf<FieldPanel?>(null) }

    LaunchedEffect(scope.companyId, attempt) {
        state = try {
            LoadState.Ready(scope.repo.contactFields(scope.companyId))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    val current = state
    if (current is LoadState.Loading) {
        SettingsSectionSkeleton(cards = 1)
        return
    }
    val fields = (current as? LoadState.Ready)?.value?.data
    SettingsCard(
        title = t(ContactFields.Copy.HEADING),
        description = if (fields?.isEmpty() == true) t(ContactFields.Copy.INTRO) else null,
        anchor = "contact-fields",
    ) {
        when (current) {
            is LoadState.Failed -> LoadError(
                current.message,
                onRetry = {
                    state = LoadState.Loading
                    attempt++
                },
                variant = LoadErrorVariant.Inline,
            )
            is LoadState.Ready -> {
                current.value.data.forEachIndexed { index, field ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    ItemRow(
                        field.label,
                        detail = plain(t(ContactFields.kindKey(field.kind))),
                        onOpen = { panel = FieldPanel.Edit(field) },
                    )
                }
                val cap = current.value.cap
                if (current.value.data.size < cap) {
                    SecondaryButton(
                        onClick = { panel = FieldPanel.New },
                        modifier = Modifier.padding(top = 6.dp),
                    ) { Text(t("settings.contactFieldsAdd")) }
                } else {
                    ReadOnlyLine(t(ContactFields.Copy.CAP_REACHED, "count" to "$cap"), Modifier.padding(top = 6.dp))
                }
            }
            is LoadState.Loading -> Unit
        }
    }

    val saved = fields.orEmpty()
    // The server keeps the whole list, so every change sends all of it.
    val save: suspend (List<ContactFieldDef>) -> Unit = { next ->
        state = LoadState.Ready(scope.repo.saveContactFields(scope.companyId, next))
        panel = null
    }
    when (val open = panel) {
        null -> Unit
        FieldPanel.New -> FieldSheet(
            scope.graph,
            field = null,
            others = saved,
            onSave = { save(saved + it) },
            onDismiss = { panel = null },
        )
        is FieldPanel.Edit -> FieldSheet(
            scope.graph,
            field = open.field,
            others = saved - open.field,
            onSave = { edited -> save(saved.map { if (it.key == edited.key) edited else it }) },
            onRemove = { panel = FieldPanel.Remove(open.field) },
            onDismiss = { panel = null },
        )
        is FieldPanel.Remove -> RemoveFieldDialog(
            scope.graph,
            open.field,
            onRemove = { save(saved - open.field) },
            onDismiss = { panel = null },
        )
    }
}

/** One field: what it is called, and its choices. The kind is asked only for a new one. */
@Composable
private fun FieldSheet(
    graph: AppGraph,
    field: ContactFieldDef?,
    others: List<ContactFieldDef>,
    onSave: suspend (ContactFieldDef) -> Unit,
    onDismiss: () -> Unit,
    onRemove: (() -> Unit)? = null,
) {
    val locale = LocalAppLocale.current
    val saves = rememberSaves(graph)
    var label by remember { mutableStateOf(field?.label.orEmpty()) }
    var kind by remember { mutableStateOf(field?.kind ?: ContactFields.KINDS.first()) }
    var choices by remember { mutableStateOf(field?.options.orEmpty().joinToString("\n")) }
    var isSaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val needsName = t("settings.contactFieldsNeedName")
    val nameTaken = t("settings.contactFieldsNameTaken")
    val isTyped = label != field?.label.orEmpty() || choices != field?.options.orEmpty().joinToString("\n")

    fun save() {
        // Answers are stored under the key, so a saved field keeps its own when it is renamed.
        val key = field?.key ?: ContactFields.key(label)
        if (key == null || label.isBlank()) {
            error = needsName
            return
        }
        if (others.any { it.key == key }) {
            error = nameTaken
            return
        }
        val options = choices.lines().map(String::trim).filter(String::isNotEmpty).take(ContactFields.OPTIONS_CAP)
        val edited = (field ?: ContactFieldDef()).copy(
            key = key,
            label = label.trim(),
            kind = kind,
            options = options.takeIf { kind == CHOICES_KIND },
        )
        isSaving = true
        error = null
        saves.launch {
            try {
                onSave(edited)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                isSaving = false
            }
        }
    }

    SettingSheet(
        title = field?.label ?: t("settings.contactFieldsAdd"),
        // Said while somebody is deciding what a field is for.
        body = if (field == null) plain(t(ContactFields.Copy.PRIVACY)) else null,
        onDismiss = onDismiss,
        closesOnTouch = !isTyped,
    ) {
        OutlinedTextField(
            value = label,
            onValueChange = { label = it.take(FIELD_LABEL_MAX) },
            label = { Text(t("settings.contactFieldLabelLabel")) },
            placeholder = { Text(t("settings.contactFieldLabelPlaceholder")) },
            singleLine = true,
            enabled = !isSaving,
            modifier = Modifier.fillMaxWidth(),
        )
        if (field == null) {
            Spacer(Modifier.height(12.dp))
            LabelAndHint(t("settings.contactFieldKindLabel"))
            SelectField(
                options = ContactFields.KINDS.map { SelectOption(it, t(ContactFields.kindKey(it))) },
                selected = kind,
                onSelect = { kind = it },
                enabled = !isSaving,
                label = t("settings.contactFieldKindLabel"),
                fillWidth = true,
            )
        }
        if (kind == CHOICES_KIND) {
            OutlinedTextField(
                value = choices,
                onValueChange = { choices = it },
                label = { Text(t("settings.contactFieldChoicesLabel")) },
                minLines = 3,
                enabled = !isSaving,
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
            )
        }
        InlineError(error)
        ButtonFlow(Modifier.padding(top = 16.dp)) {
            Button(onClick = ::save, enabled = !isSaving) {
                Text(t(if (isSaving) "common.saving" else "common.save"))
            }
            if (onRemove != null) {
                SecondaryButton(
                    onClick = onRemove,
                    enabled = !isSaving,
                    color = MaterialTheme.colorScheme.error,
                ) { Text(t("settings.contactFieldsRemove")) }
            }
        }
    }
}

@Composable
private fun RemoveFieldDialog(graph: AppGraph, field: ContactFieldDef, onRemove: suspend () -> Unit, onDismiss: () -> Unit) {
    val locale = LocalAppLocale.current
    val saves = rememberSaves(graph)
    var isPending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    ConfirmDialog(
        title = t("settings.contactFieldRemoveTitle", "name" to field.label),
        body = t(ContactFields.Copy.DELETE_WARNING),
        confirmLabel = t("settings.contactFieldsRemove"),
        destructive = true,
        pending = isPending,
        error = error,
        onDismiss = onDismiss,
        onConfirm = {
            isPending = true
            error = null
            saves.launch {
                try {
                    onRemove()
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    saves.say(cause.userMessage(locale)) { error = it }
                } finally {
                    isPending = false
                }
            }
        },
    )
}
