package com.loonext.android.features.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.IconSize

/** A visit in a list that is about to be saved. The tick takes it along or leaves it out, and pressing the rest changes it. */
@Composable
internal fun VisitRow(
    title: String,
    /** Off, nothing happens to it. */
    isOn: Boolean,
    /** Null where there is nothing to choose between. */
    onToggle: ((Boolean) -> Unit)?,
    /** Null for one that this list can't change. */
    onOpen: (() -> Unit)?,
    /** Scrolls until it is in view. */
    isShown: Boolean,
    words: @Composable ColumnScope.() -> Unit,
) {
    val place = remember { BringIntoViewRequester() }
    LaunchedEffect(isShown) {
        if (!isShown) return@LaunchedEffect
        withFrameNanos { }
        place.bringIntoView()
    }
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (isOn) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth().bringIntoViewRequester(place),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (onToggle != null) {
                Checkbox(checked = isOn, onCheckedChange = onToggle, modifier = Modifier.semantics { contentDescription = title })
            }
            OpensRow(onOpen, if (onToggle == null) Modifier.padding(start = 14.dp) else Modifier, words)
        }
    }
}

/** Words that open something, with the arrow that says so. */
@Composable
internal fun OpensRow(onOpen: (() -> Unit)?, modifier: Modifier = Modifier, words: @Composable ColumnScope.() -> Unit) {
    val opens = onOpen?.let { Modifier.clickable(role = Role.Button, onClick = it) } ?: Modifier
    Row(Modifier.fillMaxWidth().then(opens).then(modifier).padding(end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp), content = words)
        if (onOpen != null) {
            Icon(
                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}
