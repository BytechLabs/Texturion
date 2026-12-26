package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material3.IconButton
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.IconSize
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.ui.common.AiOrb
import com.loonext.android.ui.common.AiOrbState

/*
 * #716: pins as one collapsed row, and Lou's catch-up as one line above the
 * composer. Neither stacks chrome above the first message: the pins are one
 * row until opened, and the catch-up offer sits beside the input.
 */

private const val PINS_PREFS = "loonext.thread-pins-open"
private const val CATCH_UP_PREFS = "loonext.catch-up-answered"

/** Pins newest-pin-first, as the web stack lists them. */
internal fun pinsNewestFirst(messages: List<Message>): List<Message> =
    messages.filter { it.pinned_at != null }.sortedByDescending { it.pinned_at }

/** Whether this conversation was left with its pins open on this device. */
internal fun readPinsOpen(context: Context, conversationId: String): Boolean =
    context.getSharedPreferences(PINS_PREFS, Context.MODE_PRIVATE)
        .getBoolean(conversationId, false)

internal fun writePinsOpen(context: Context, conversationId: String, open: Boolean) {
    context.getSharedPreferences(PINS_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putBoolean(conversationId, open)
        .apply()
}

/** The message the hint was last answered for, by Recap or Not now. */
internal fun readCatchUpAnswered(context: Context, conversationId: String): String? =
    context.getSharedPreferences(CATCH_UP_PREFS, Context.MODE_PRIVATE)
        .getString(conversationId, null)

internal fun writeCatchUpAnswered(context: Context, conversationId: String, messageId: String) {
    context.getSharedPreferences(CATCH_UP_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(conversationId, messageId)
        .apply()
}

/**
 * The newest customer-visible message somebody else sent. The hint comes back
 * when this changes: the member's own reply is not news they need a recap of.
 */
internal fun newestNotMineId(messages: List<Message>, meUserId: String): String? =
    messages
        .filter {
            (it.direction == MessageDirection.INBOUND || it.direction == MessageDirection.OUTBOUND) &&
                it.sent_by_user_id != meUserId
        }
        .maxWithOrNull(
            compareBy<Message>({ parseServerTime(it.created_at)?.toEpochMilli() ?: Long.MIN_VALUE }, { it.id }),
        )
        ?.id

/**
 * Whether the one-line offer shows: the shared offer rule says so, nothing is
 * being asked or already answered on screen, and the newest message from
 * someone else is one the reader has not already waved the offer off for.
 */
internal fun catchUpHintShown(
    offered: Boolean,
    recapOpen: Boolean,
    newestNotMineId: String?,
    answeredId: String?,
): Boolean = offered && !recapOpen && newestNotMineId != null && answeredId != newestNotMineId

/**
 * What somebody pinned, said in full words on one line (D245): an address, a
 * gate code. Pressing it goes to the message. With several, the newest shows
 * and the rest open under it, which each conversation remembers.
 */
@Composable
internal fun PinnedStack(
    conversationId: String,
    pinned: List<Message>,
    onJump: (String) -> Unit,
) {
    val context = LocalContext.current
    var open by remember(conversationId) {
        mutableStateOf(readPinsOpen(context, conversationId))
    }
    if (pinned.isEmpty()) return
    val multiple = pinned.size > 1
    Column(
        Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .then(if (open) Modifier.heightIn(max = 192.dp).verticalScroll(rememberScrollState()) else Modifier),
    ) {
        (if (open) pinned else pinned.take(1)).forEachIndexed { index, message ->
            val words = snippetOf(message)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier
                        .weight(1f)
                        .clickable(role = Role.Button, onClickLabel = t("thread.pinnedJump")) { onJump(message.id) }
                        .heightIn(min = 48.dp)
                        .padding(start = 16.dp, end = if (multiple) 0.dp else 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        Icons.Outlined.PushPin,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Small),
                    )
                    Text(
                        words,
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (!multiple) {
                        Icon(
                            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
                if (multiple && index == 0) {
                    IconButton(onClick = {
                        open = !open
                        writePinsOpen(context, conversationId, open)
                    }) {
                        Icon(
                            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                            contentDescription = if (open) t("thread.collapse") else t("thread.pinnedCount", "count" to "${pinned.size}"),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Lou offering a catch-up, as one line above the composer. It asks for nothing
 * by itself: pressing it is what spends a call, and putting it away is never a
 * dead end, because the conversation menu keeps the same words.
 */
@Composable
internal fun CatchUpHint(
    onRecap: () -> Unit,
    onNotNow: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.padding(horizontal = 18.dp, vertical = 3.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(topStartPercent = 50, bottomStartPercent = 50))
                    .clickable(onClick = onRecap, role = Role.Button)
                    .heightIn(min = 44.dp)
                    .padding(start = 16.dp, end = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                AiOrb(state = AiOrbState.Idle, size = 14.dp)
                Text(t("recordMenu.catchUp"), style = MaterialTheme.typography.labelLarge)
            }
            IconButton(onClick = onNotNow, modifier = Modifier.size(44.dp)) {
                Icon(
                    Icons.Outlined.Close,
                    contentDescription = t("thread.notNow"),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Small),
                )
            }
        }
    }
}
