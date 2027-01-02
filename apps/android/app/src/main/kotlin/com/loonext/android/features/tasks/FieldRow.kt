package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.colors
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.MenuArrow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.isLargeText

internal val LINE_BREAK = Regex("\\s*\n\\s*")

/** Puts an icon button's icon, not its wider touch area, at the edge. */
private val ROW_END = 6.dp

/** Keeps the first line of a value level with its icon at any text size. */
@Composable
internal fun fieldLinePadding(style: TextStyle): Dp {
    val line = with(LocalDensity.current) { style.lineHeight.toDp() }
    return ((TASK_TOUCH - line) / 2).coerceAtLeast(4.dp)
}

/** One fact about a task: an icon, the value you press to change it, and what else you can do with it. */
@Composable
internal fun FieldRow(
    /** Null keeps its space, for a line that belongs to the row above. */
    icon: ImageVector?,
    modifier: Modifier = Modifier,
    /** In the colour of everything late, as in the conversation. */
    late: Boolean = false,
    iconInk: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    /** A button with words, which goes under the value when the text is large. */
    wideAction: (@Composable () -> Unit)? = null,
    action: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val largeText = isLargeText()
    val colors = if (late) LeadTone.LATE.colors() else null
    Row(
        modifier.fillMaxWidth()
            .then(if (colors != null) Modifier.background(colors.fill) else Modifier)
            .padding(start = TASK_ROW_START, end = ROW_END),
    ) {
        Box(Modifier.size(TASK_TOUCH), contentAlignment = Alignment.Center) {
            if (icon != null) {
                Icon(
                    icon,
                    contentDescription = null,
                    tint = colors?.ink ?: iconInk,
                    modifier = Modifier.size(IconSize.Large),
                )
            }
        }
        val beside = wideAction.takeUnless { largeText }
        // Words keep the page's margin. An icon button has room of its own.
        val side = TASK_SIDE - ROW_END
        Column(Modifier.weight(1f).padding(end = if (beside == null && action == null) side else 0.dp)) {
            content()
            if (largeText) wideAction?.invoke()
        }
        if (beside != null) {
            Box(Modifier.padding(end = side)) { beside() }
        }
        action?.invoke()
    }
}

/** A value that opens its picker. [label] names the field to a screen reader when the value alone doesn't. */
@Composable
internal fun FieldButton(
    text: String,
    /** Null for what can only be read. */
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    /** Offers something the task doesn't have yet. */
    empty: Boolean = false,
    label: String? = null,
    color: Color = MaterialTheme.colorScheme.onSurface,
    weight: FontWeight? = null,
) {
    val style = MaterialTheme.typography.bodyLarge
    val name = label?.let { "$it: $text" }
    Text(
        text,
        style = style,
        fontWeight = weight,
        color = if (empty) MaterialTheme.colorScheme.onSurfaceVariant else color,
        modifier = modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.small)
            .then(if (onClick == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onClick))
            .then(if (name == null) Modifier else Modifier.semantics { contentDescription = name })
            .heightIn(min = TASK_TOUCH)
            .padding(vertical = fieldLinePadding(style)),
    )
}

/** A value whose press opens a menu, with the arrow of every button that does. */
@Composable
internal fun FieldMenuButton(text: String, enabled: Boolean, onClick: () -> Unit) {
    val style = MaterialTheme.typography.bodyLarge
    Row(
        Modifier
            .clip(MaterialTheme.shapes.small)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .heightIn(min = TASK_TOUCH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(text, Modifier.weight(1f, fill = false).padding(vertical = fieldLinePadding(style)), style = style)
        MenuArrow()
    }
}

/** A small button with an icon: an extra to add, or an action beside a value. */
@Composable
internal fun IconTextButton(icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    SecondaryButton(onClick = onClick, modifier = modifier, compact = true) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(IconSize.Small))
        Spacer(Modifier.width(6.dp))
        Text(label)
    }
}

/** Text edited where it's shown. It saves when you leave it, the screen or the app. */
@Composable
internal fun FieldText(
    value: String,
    /** `was` is the text it was written over. */
    onSave: (text: String, was: String) -> Unit,
    label: String,
    maxLength: Int,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    style: TextStyle = MaterialTheme.typography.bodyLarge,
    /** Enter starts a new line rather than saving. */
    multiline: Boolean = false,
    /** Emptied text goes back to what it was. */
    required: Boolean = false,
    /** A form reads the text at any moment, so it's handed over with every key. */
    asTyped: Boolean = false,
    /** `#` offers tasks and customers to refer to. */
    references: ReferenceSource? = null,
    /** Counts the saves that failed: what was typed stays, and leaving the field tries again. */
    saveFailures: Int = 0,
    /** It was just asked for, so the keyboard comes up with it. */
    startsFocused: Boolean = false,
) {
    val focusManager = LocalFocusManager.current
    val focusRequester = remember { FocusRequester() }
    var field by remember { mutableStateOf(TextFieldValue(value)) }
    var shown by remember { mutableStateOf(value) }
    var saved by remember { mutableStateOf(value) }
    var base by remember { mutableStateOf(value) }
    var failures by remember { mutableIntStateOf(saveFailures) }
    var focused by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(startsFocused) }
    val currentOnSave by rememberUpdatedState(onSave)

    // During composition, because a key pressed before an effect runs would be undone by it.
    if (value != shown) {
        // Words still being typed are not replaced by a reload. The same words are left
        // alone too, because setting them again puts the cursor at the start.
        if (field.text == saved) {
            if (field.text != value) field = TextFieldValue(value)
            base = value
        }
        shown = value
        saved = value
    }
    if (saveFailures != failures) {
        failures = saveFailures
        saved = value
    }
    LaunchedEffect(editing) { if (editing) focusRequester.requestFocus() }

    fun save() {
        val text = field.text.trim()
        if (required && text.isEmpty()) {
            field = TextFieldValue(saved)
            return
        }
        if (text == saved.trim()) return
        saved = text
        field = field.copy(text = text)
        currentOnSave(text, base)
        base = text
    }
    DisposableEffect(Unit) { onDispose { save() } }
    // Android can close an app in the background without disposing its screen.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { save() }

    fun type(next: TextFieldValue) {
        // A pasted title or address stays one line.
        val text = if (multiline) next.text else next.text.replace(LINE_BREAK, " ")
        field = if (text == next.text && text.length <= maxLength) next else next.copy(text = text.take(maxLength))
        if (asTyped && field.text != saved) {
            saved = field.text
            onSave(field.text, base)
        }
    }

    val padding = fieldLinePadding(style)
    val hasChips = references != null && remember(field.text) { parseReferenceTokens(field.text).isNotEmpty() }
    Column(modifier.fillMaxWidth()) {
        if (hasChips && !focused && !editing) {
            // A chip opens what it names. A press anywhere else edits.
            Box(
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button) { editing = true }
                    .semantics { contentDescription = label }
                    .heightIn(min = TASK_TOUCH)
                    .padding(vertical = padding),
            ) {
                ReferenceText(field.text, references, style = style)
            }
            return@Column
        }
        BasicTextField(
            value = field,
            onValueChange = ::type,
            textStyle = style.copy(color = if (style.color == Color.Unspecified) MaterialTheme.colorScheme.onSurface else style.color),
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                imeAction = if (multiline) ImeAction.Default else ImeAction.Done,
            ),
            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
            decorationBox = { inner ->
                Box(Modifier.heightIn(min = TASK_TOUCH).padding(vertical = padding)) {
                    if (field.text.isEmpty()) {
                        Text(placeholder, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    inner()
                }
            },
            modifier = Modifier
                .fillMaxWidth()
                .focusRequester(focusRequester)
                .onPreviewKeyEvent { event ->
                    val finishes = !multiline && event.key == Key.Enter
                    if (finishes && event.type == KeyEventType.KeyUp) focusManager.clearFocus()
                    finishes
                }
                .onFocusChanged {
                    if (focused && !it.isFocused) {
                        editing = false
                        save()
                    }
                    focused = it.isFocused
                }
                .semantics { contentDescription = label },
        )
        if (focused) ReferencePickerFor(references, field, ::type)
    }
}
