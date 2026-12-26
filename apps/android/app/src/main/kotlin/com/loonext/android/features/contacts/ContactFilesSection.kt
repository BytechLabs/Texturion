package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.t
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.features.thread.GalleryFileRow
import com.loonext.android.features.thread.GalleryPhoto
import com.loonext.android.features.thread.GalleryScope
import com.loonext.android.features.thread.GalleryView
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.galleryItemsFor
import com.loonext.android.features.thread.rememberGallery
import com.loonext.android.features.thread.rememberGalleryActions
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList

private const val PHOTOS_PER_ROW = 3
private const val PHOTO_CAP = 2 * PHOTOS_PER_ROW

/**
 * #740: the customer's newest photos and files, from every conversation and
 * task they have. The gallery, one press away, holds the rest.
 */
@Composable
internal fun ContactFilesSection(
    graph: AppGraph,
    companyId: String,
    contactId: String,
    onSeeAll: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val repo = remember(graph) { MessagingRepository(graph.api) }
    var refreshKey by remember(contactId) { mutableIntStateOf(0) }
    val state = rememberGallery(repo, graph.storeCache, companyId, GalleryScope.contact(contactId), refreshKey)
    val actions = rememberGalleryActions(
        repo,
        companyId,
        onNotice = { graph.taskNotices.tryEmit(TaskNotice(it)) },
        onReported = { refreshKey++ },
    )

    when (state) {
        is LoadState.Loading -> PaperCard(modifier.fillMaxWidth()) {
            SkeletonList(rows = 2, avatar = false)
        }

        is LoadState.Failed -> LoadError(
            state.message,
            onRetry = { refreshKey++ },
            variant = LoadErrorVariant.Inline,
            modifier = modifier,
        )

        is LoadState.Ready -> {
            val items = state.value.items
            if (items.isEmpty()) {
                EmptyState(
                    title = t("contactsTasks.noFilesYet"),
                    description = t("contactsTasks.noFilesYetDetail"),
                    icon = Icons.Outlined.Image,
                    size = EmptyStateSize.Panel,
                    modifier = modifier,
                )
                return
            }
            val photos = galleryItemsFor(GalleryView.Images, items).take(PHOTO_CAP)
            val files = cappedRows(galleryItemsFor(GalleryView.Files, items), showAll = false)
            Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (photos.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        photos.chunked(PHOTOS_PER_ROW).forEach { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                row.forEach { GalleryPhoto(it, actions.open, actions.report, Modifier.weight(1f)) }
                                repeat(PHOTOS_PER_ROW - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
                if (files.isNotEmpty()) {
                    PaperCard(Modifier.fillMaxWidth()) {
                        files.forEachIndexed { index, item ->
                            GalleryFileRow(item, actions.open, actions.report, actions.mintOriginal)
                            if (index < files.lastIndex) RowDivider()
                        }
                    }
                }
                if (state.value.nextCursor != null || photos.size + files.size < items.size) {
                    SecondaryButton(onClick = onSeeAll, compact = true) {
                        Text(t("contactsTasks.seeAllFiles"))
                    }
                }
            }
        }
    }
}
