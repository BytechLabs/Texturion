package com.loonext.android.features.contacts

import com.loonext.android.ui.common.IconSize
import androidx.compose.foundation.layout.Arrangement
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.AddChip
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.ConfirmDialog
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import com.loonext.android.core.model.ContactTag
import com.loonext.android.core.model.MergedFrom
import com.loonext.android.core.model.Tag
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText

/** The tags a customer carries, in the Edit form: the same list the conversations use. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ContactTagsField(
    tags: List<ContactTag>,
    available: List<Tag>,
    onAdd: suspend (tagId: String?, name: String?) -> Unit,
    onRemove: suspend (tagId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val work = rememberFormWork()
    var picking by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }
    var typed by remember { mutableStateOf("") }

    fun stopCreating() {
        creating = false
        typed = ""
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        FormLabel(t("contactsTasks.tagsHeading"))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (tag in tags) {
                InputChip(
                    selected = false,
                    onClick = { work.run { onRemove(tag.id) } },
                    label = { Text(tag.name) },
                    trailingIcon = {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = t("contactsTasks.tagRemove", "name" to tag.name),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    },
                )
            }
            if (!creating) {
                Box {
                    AddChip(t("contactsTasks.tagAdd"), onClick = { picking = true })
                    ActionMenu(
                        picking,
                        onDismiss = { picking = false },
                        available.filter { tag -> tags.none { it.id == tag.id } }
                            .map { tag -> LineAction(tag.name) { work.run { onAdd(tag.id, null) } } } +
                            LineAction(t("contactsTasks.tagNew")) { creating = true },
                    )
                }
            }
        }
        if (creating) {
            OutlinedTextField(
                value = typed,
                onValueChange = { typed = it.take(80) },
                label = { Text(t("contactsTasks.tagNew")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            FormAdding(
                isReady = typed.isNotBlank() && !work.isBusy,
                onAdd = { typed.trim().let { name -> work.run(onSaved = ::stopCreating) { onAdd(null, name) } } },
                onCancel = ::stopCreating,
            )
        }
        FormError(work)
    }
}

/**
 * #695 - "Merged from Jane Smith (Nov 2)", and the way back.
 *
 * Shown on the SURVIVING contact for the most recent record folded into it.
 * Unmerge is gated like merge (`settings.manage`): the line is information for
 * everybody, the action only for those who could have done the merge.
 *
 * The confirmation says what does NOT come back (the threads stay put, an
 * opt-out stays) before the button does anything.
 */
@Composable
fun MergedFromRow(
    mergedFrom: MergedFrom,
    canUnmerge: Boolean,
    onUnmerge: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    var confirming by remember(mergedFrom.id) { mutableStateOf(false) }
    val name = describeContact(mergedFrom.name, mergedFrom.phone_e164)
    val line = timedText(locale) { time ->
        t("contactsTasks.mergedFromLine", "name" to name, "date" to time(mergedFrom.merged_at))
    }

    Row(
        modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            line.visible,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f).spokenAs(line),
        )
        if (canUnmerge) {
            SecondaryButton(onClick = { confirming = true }, compact = true) {
                Text(t("contactsTasks.unmergeAction"))
            }
        }
    }

    if (confirming) {
        ConfirmDialog(
            title = t("contactsTasks.unmergeTitle", "name" to name),
            body = t("contactsTasks.unmergeBody", "name" to name),
            confirmLabel = t("contactsTasks.unmergeConfirm"),
            onConfirm = {
                haptics.confirm()
                confirming = false
                onUnmerge()
            },
            onDismiss = {
                confirming = false
            },
        )
    }
}
