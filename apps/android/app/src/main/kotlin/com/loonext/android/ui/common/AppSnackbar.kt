package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarDefaults
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarVisuals
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t

/**
 * #710/#735: where "View Trash" goes. The route host provides the action that
 * pushes the native Trash screen; a screen shown outside the host (a preview,
 * a test) has nothing to open, so the default does nothing.
 */
val LocalOpenTrash = staticCompositionLocalOf<() -> Unit> { {} }

/**
 * A delete notice: "View Trash", then the Undo as the main button in the corner.
 * Material's snackbar carries one action, so [AppSnackbarHost] draws both side by
 * side whenever the visuals are this type.
 */
class TrashSnackbarVisuals(
    override val message: String,
    override val actionLabel: String,
    val trashLabel: String,
) : SnackbarVisuals {
    override val withDismissAction: Boolean = false
    override val duration: SnackbarDuration = SnackbarDuration.Indefinite
}

/** The labels of the actions a snackbar shows, in order. Pure, for tests. */
fun snackbarActionLabels(visuals: SnackbarVisuals): List<String> = listOfNotNull(
    (visuals as? TrashSnackbarVisuals)?.trashLabel,
    visuals.actionLabel,
)

/** The app's snackbar: its actions look like buttons, and a delete notice also offers the Trash. */
@Composable
fun AppSnackbarHost(state: SnackbarHostState, modifier: Modifier = Modifier) {
    val openTrash = LocalOpenTrash.current
    // A button drawn larger than its touch area would reach the notice's edge.
    val room = if (isLargeText()) 6.dp else 0.dp
    SnackbarHost(state, modifier.aboveNoticeFloor()) { data ->
        val visuals = data.visuals
        Snackbar(
            modifier = Modifier.padding(12.dp),
            actionOnNewLine = visuals is TrashSnackbarVisuals,
            action = visuals.actionLabel?.let { label ->
                {
                    Row(Modifier.padding(vertical = room), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (visuals is TrashSnackbarVisuals) {
                            SnackbarButton(visuals.trashLabel) {
                                data.dismiss()
                                openTrash()
                            }
                            MainSnackbarButton(label, data::performAction)
                        } else {
                            SnackbarButton(label, data::performAction)
                        }
                    }
                }
            },
            dismissAction = if (visuals.withDismissAction) {
                {
                    IconButton(onClick = data::dismiss) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = t("common.close"),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            } else {
                null
            },
        ) { Text(visuals.message) }
    }
}

@Composable
private fun SnackbarButton(label: String, onClick: () -> Unit) {
    SecondaryButton(onClick = onClick, color = SnackbarDefaults.actionColor, compact = true) { Text(label) }
}

@Composable
private fun MainSnackbarButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.touchTarget().defaultMinSize(minWidth = COMPACT_HEIGHT, minHeight = COMPACT_HEIGHT),
        colors = ButtonDefaults.buttonColors(
            containerColor = SnackbarDefaults.actionColor,
            contentColor = SnackbarDefaults.color,
        ),
        contentPadding = COMPACT_PADDING,
    ) { Text(label) }
}
