package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberHaptics
import java.util.UUID

private const val LINE_MAX_LENGTH = 200

/** D236: what there is to do on the task, ticked off here. On a repeating task the lines come back every time. */
@Composable
internal fun TaskChecklist(
    lines: List<ChecklistLine>,
    readOnly: Boolean,
    editor: TaskEditor,
    modifier: Modifier = Modifier,
) {
    val haptics = rememberHaptics()
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = TASK_SIDE),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                t("contactsTasks.checklist"),
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.weight(1f).asHeading(),
            )
            if (lines.isNotEmpty()) ProgressText(lines)
        }
        lines.forEach { line ->
            key(line.id) {
                ChecklistRow(
                    line,
                    onTick = if (readOnly) {
                        null
                    } else {
                        { done ->
                            if (done) haptics.confirm() else haptics.tap()
                            editor.changeChecklist(ChecklistChange(id = line.id, done = done))
                        }
                    },
                    onText = { if (it.isEmpty()) editor.removeLine(line) else editor.changeChecklist(ChecklistChange(id = line.id, text = it)) },
                    onRemove = { editor.removeLine(line) },
                    saveFailures = editor.saveFailures,
                )
            }
        }
        if (!readOnly) NewLine(startsHere = lines.isEmpty()) { editor.changeChecklist(ChecklistChange(add = it)) }
    }
}

/** How far along an open task's checklist is, on its row in a list. */
@Composable
internal fun ChecklistProgress(lines: List<ChecklistLine>) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(
            Icons.Outlined.Checklist,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Small),
        )
        ProgressText(lines)
    }
}

@Composable
private fun ProgressText(lines: List<ChecklistLine>) {
    Text(
        t("contactsTasks.checklistProgress", "done" to "${lines.count { it.done }}", "total" to "${lines.size}"),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun ChecklistRow(
    line: ChecklistLine,
    /** Null for somebody who can only look. */
    onTick: ((Boolean) -> Unit)?,
    onText: (String) -> Unit,
    onRemove: () -> Unit,
    saveFailures: Int,
) {
    val style = MaterialTheme.typography.bodyLarge.copy(
        color = if (line.done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
        textDecoration = if (line.done) TextDecoration.LineThrough else null,
    )
    var writing by remember { mutableStateOf(false) }
    val removes = t("contactsTasks.checklistRemove", "item" to line.text)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = TASK_ROW_START, end = 6.dp)
            .onFocusChanged { writing = it.hasFocus },
    ) {
        Box(Modifier.size(TASK_TOUCH), contentAlignment = Alignment.Center) {
            Checkbox(
                checked = line.done,
                onCheckedChange = onTick,
                enabled = onTick != null,
                modifier = Modifier.semantics {
                    contentDescription = line.text
                    if (onTick != null) {
                        customActions = listOf(CustomAccessibilityAction(removes) { onRemove(); true })
                    }
                },
            )
        }
        if (onTick == null) {
            Text(line.text, style = style, modifier = Modifier.weight(1f).padding(vertical = fieldLinePadding(style)))
        } else {
            FieldText(
                value = line.text,
                onSave = { text, _ -> onText(text) },
                label = line.text,
                maxLength = LINE_MAX_LENGTH,
                modifier = Modifier.weight(1f),
                style = style,
                saveFailures = saveFailures,
            )
            // Only beside the line being written. It keeps its place, so nothing moves.
            if (writing) RowIcon(Icons.Outlined.Close, removes, onRemove) else Spacer(Modifier.size(TASK_TOUCH))
        }
    }
}

/** Enter adds a line and waits for the next one. A pasted list becomes one line each. */
@Composable
private fun NewLine(startsHere: Boolean, onAdd: (List<ChecklistLine>) -> Unit) {
    var draft by remember { mutableStateOf("") }
    var focused by remember { mutableStateOf(false) }
    val currentOnAdd by rememberUpdatedState(onAdd)
    val focus = remember { FocusRequester() }
    // An empty list is only here because somebody pressed Checklist to write in it.
    LaunchedEffect(Unit) { if (startsHere) focus.requestFocus() }

    fun add(typed: String) {
        draft = ""
        val lines = typed.lines().map { it.trim().take(LINE_MAX_LENGTH) }.filter(String::isNotEmpty)
        if (lines.isNotEmpty()) currentOnAdd(lines.map { ChecklistLine(UUID.randomUUID().toString(), it) })
    }
    // Leaving the task or the app keeps a line still being written.
    DisposableEffect(Unit) { onDispose { add(draft) } }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { add(draft) }

    val label = t("contactsTasks.checklistAdd")
    val style = MaterialTheme.typography.bodyLarge
    BasicTextField(
        value = draft,
        onValueChange = { if ('\n' in it) add(it) else draft = it.take(LINE_MAX_LENGTH) },
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
        keyboardActions = KeyboardActions(onNext = { add(draft) }),
        decorationBox = { inner ->
            Row(Modifier.fillMaxWidth()) {
                Box(Modifier.size(TASK_TOUCH), contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Outlined.Add,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
                Box(Modifier.weight(1f).heightIn(min = TASK_TOUCH).padding(vertical = fieldLinePadding(style))) {
                    if (draft.isEmpty()) Text(label, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    inner()
                }
            }
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = TASK_ROW_START, end = TASK_SIDE)
            .focusRequester(focus)
            .onPreviewKeyEvent { event ->
                val finishes = event.key == Key.Enter
                if (finishes && event.type == KeyEventType.KeyUp) add(draft)
                finishes
            }
            .onFocusChanged {
                if (focused && !it.isFocused) add(draft)
                focused = it.isFocused
            }
            .semantics { contentDescription = label },
    )
}
