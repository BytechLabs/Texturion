package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.features.shell.LocalShellPageActive

/** Whether a tab has a bar at its foot. The shell draws its fade and main action over that spot. */
class ShellFoot {
    var isTaken by mutableStateOf(false)
}

val LocalShellFoot = compositionLocalOf { ShellFoot() }

/** The one thing people do most to the picked rows of a list. */
class SelectionMainAction(
    val label: String,
    val icon: ImageVector,
    val isEnabled: Boolean = true,
    val onClick: () -> Unit,
)

/**
 * What can be done to the picked rows of a list, always in one row: a way out, how many are
 * picked, one main action, and a menu with the rest. It lies over the foot of the list, so picking
 * the first row moves nothing. [onHeight] is the room to leave under the last row and any message;
 * it goes back to zero with the bar.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun BoxScope.SelectionBar(
    /** Null when everything the filter matches is picked, which nobody has counted. */
    count: Int?,
    onLeave: () -> Unit,
    onHeight: (Dp) -> Unit,
    modifier: Modifier = Modifier,
    main: SelectionMainAction? = null,
    isBusy: Boolean = false,
    /** What the menu's button is called when one row is picked and the menu is that row's own. */
    menuLabel: String? = null,
    /** False when nothing in the menu is allowed: no button that opens an empty menu. */
    hasMenu: Boolean = true,
    menu: @Composable (isOpen: Boolean, onDismiss: () -> Unit) -> Unit,
) {
    var isMenuOpen by remember { mutableStateOf(false) }
    val density = LocalDensity.current
    val canvas = MaterialTheme.colorScheme.background
    val report by rememberUpdatedState(onHeight)
    val foot = LocalShellFoot.current
    val isOnScreen = LocalShellPageActive.current
    DisposableEffect(foot, isOnScreen) {
        if (isOnScreen) foot.isTaken = true
        onDispose { if (isOnScreen) foot.isTaken = false }
    }
    DisposableEffect(Unit) { onDispose { report(0.dp) } }
    Surface(
        color = MaterialTheme.colorScheme.secondaryContainer,
        shape = RoundedCornerShape(22.dp),
        shadowElevation = 6.dp,
        modifier = modifier
            .align(Alignment.BottomCenter)
            .onSizeChanged { report(with(density) { it.height.toDp() }) }
            // No slivers of rows between the bar and what is under it.
            .drawBehind { drawRect(canvas, topLeft = Offset(0f, size.height / 2)) }
            .padding(vertical = 8.dp)
            // Read before the list, which can be long.
            .semantics {
                isTraversalGroup = true
                traversalIndex = -1f
            },
    ) {
        Row(
            Modifier.fillMaxWidth().padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onLeave, enabled = !isBusy) {
                Icon(Icons.Outlined.Close, contentDescription = t("inbox.bulkClearSelectionAria"))
            }
            val picked = if (count == null) t("common.bulkSelectedAllMatching") else t("common.bulkSelectedCount", "count" to "$count")
            // Past large text the button leaves room for the number alone.
            val short = count?.takeIf { main != null && isLargeText() }?.toString()
            Text(
                short ?: picked,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).announcesChanges().semantics { if (short != null) contentDescription = picked },
            )
            if (main != null) {
                Button(
                    onClick = main.onClick,
                    enabled = main.isEnabled && !isBusy,
                    contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                ) {
                    Icon(main.icon, contentDescription = null, modifier = Modifier.size(IconSize.Default))
                    Spacer(Modifier.width(8.dp))
                    Text(main.label, maxLines = 1)
                }
            }
            Box(contentAlignment = Alignment.Center) {
                if (isBusy) {
                    LoadingIndicator()
                } else if (hasMenu) {
                    IconButton(onClick = { isMenuOpen = true }) {
                        Icon(Icons.Outlined.MoreVert, contentDescription = menuLabel ?: t("recordMenu.moreActions"))
                    }
                }
                menu(isMenuOpen) { isMenuOpen = false }
            }
        }
    }
}
