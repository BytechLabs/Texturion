package com.loonext.android.features.tasks

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.jobs.groupJobPhotos
import com.loonext.android.core.model.TaskAttachmentItem
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The photos and files on a task, by the visit each arrived on. */
@Composable
internal fun TaskFiles(
    task: TaskDetail,
    mutations: TaskMutations,
    companyId: String,
    nameOf: (String?) -> String?,
    onError: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (task.attachments.isEmpty()) return
    Column(modifier.fillMaxWidth()) {
        TaskSectionHeading(t("contactsTasks.attachments"), Modifier.padding(horizontal = TASK_SIDE))
        groupJobPhotos(task.attachments).forEach { group ->
            Box(Modifier.padding(horizontal = TASK_SIDE)) {
                PhotoGroupHeader(
                    phase = group.workPhase,
                    at = group.at,
                    addedByUserId = group.addedByUserId,
                    fromCustomer = group.noteId == null,
                    nameOf = nameOf,
                )
            }
            AttachmentRow(
                group.items,
                mutations,
                companyId,
                onError,
                contentPadding = PaddingValues(horizontal = TASK_SIDE),
                modifier = Modifier.padding(bottom = 10.dp),
            )
        }
        if (task.allowed_actions?.contains("share_photos") == true) {
            Box(Modifier.padding(horizontal = TASK_SIDE)) {
                ShareJobPhotos(
                    taskId = task.id,
                    photoCount = task.attachments.count { it.kind == "image" },
                    mutations = mutations,
                    companyId = companyId,
                    onError = onError,
                )
            }
        }
    }
}

@Composable
internal fun AttachmentRow(
    items: List<TaskAttachmentItem>,
    mutations: TaskMutations,
    companyId: String,
    onError: (String) -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(),
) {
    LazyRow(
        modifier,
        contentPadding = contentPadding,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(items, key = { it.id }) { AttachmentCell(it, mutations, companyId, onError) }
    }
}

/** One photo or file. Its link is short-lived, so it is asked for each time and never kept. */
@Composable
private fun AttachmentCell(
    item: TaskAttachmentItem,
    mutations: TaskMutations,
    companyId: String,
    onError: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    fun open() {
        scope.launch {
            try {
                // #240: another app gets the file itself, not the small picture shown here.
                val fresh = mutations.attachmentUrl(companyId, item.id, "original").url
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fresh)))
            } catch (cause: Exception) {
                onError(cause.userMessage(locale))
            }
        }
    }

    if (item.kind == "image") {
        var url by remember(item.id) { mutableStateOf<String?>(null) }
        var failed by remember(item.id) { mutableStateOf(false) }
        LaunchedEffect(item.id) {
            try {
                url = mutations.attachmentUrl(companyId, item.id).url
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                failed = true
                onError(cause.userMessage(locale))
            }
        }
        Surface(
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.size(96.dp),
        ) {
            when {
                url != null -> AsyncImage(
                    model = url,
                    contentDescription = item.file_name ?: t("contactsTasks.photo"),
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable(role = Role.Button, onClick = ::open),
                )

                failed -> LoadError(t("contactsTasks.couldntLoad"))

                else -> Box(Modifier.fillMaxSize())
            }
        }
    } else {
        // A tappable paper card: pressScale shares the click's interaction
        // source so the card gives under the finger.
        val pressInteraction = remember(item.id) { MutableInteractionSource() }
        Surface(
            onClick = ::open,
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            interactionSource = pressInteraction,
            modifier = Modifier
                .width(180.dp)
                .pressScale(pressInteraction),
        ) {
            Row(
                Modifier.padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    Icons.Outlined.Description,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.width(8.dp))
                Column {
                    Text(
                        item.file_name ?: t("contactsTasks.file"),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        formatBytes(item.size_bytes),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

internal fun formatBytes(bytes: Long?): String = when {
    bytes == null -> ""
    bytes >= 1024 * 1024 -> "%.1f MB".format(bytes / 1024.0 / 1024.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}
