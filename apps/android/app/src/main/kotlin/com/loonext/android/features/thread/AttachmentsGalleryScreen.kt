package com.loonext.android.features.thread

import com.loonext.android.ui.common.IconSize
import android.content.Intent
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.PlayArrow
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.ConfirmDialog
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.InsertDriveFile
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.data.StoreCache
import com.loonext.android.core.model.GalleryItem
import com.loonext.android.features.compose.MmsKind
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.DropdownMenu
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/**
 * "Photos & files" (#165): the gallery of a conversation, or of everything a
 * customer has: MMS photos + note/task files in one newest-first stream, split
 * by an Images | Files toggle. Cache-first (#176):
 * a revisit paints the last snapshot instantly while page 1 revalidates
 * silently — that refetch is also the per-view signed-URL mint (item URLs are
 * short-lived, so fresh head rows replace stale ones as they land). Files open
 * externally via ACTION_VIEW.
 */
@Composable
internal fun AttachmentsGalleryScreen(
    repo: MessagingRepository,
    cache: StoreCache,
    companyId: String,
    galleryScope: GalleryScope,
    contactName: String,
    onBack: () -> Unit,
    onNotice: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    BackHandler(onBack = onBack)
    val scope = rememberCoroutineScope()
    // #228: the paging failure below is reported from a coroutine and read on
    // this screen, and neither is a place a @Composable lookup can go.
    val locale = LocalAppLocale.current

    var view by remember { mutableStateOf(GalleryView.Images) }
    var loadingMore by remember(galleryScope) { mutableStateOf(false) }
    var refreshKey by remember(galleryScope) { mutableIntStateOf(0) }

    val cacheKey = CacheKeys.gallery(companyId, galleryScope.id)
    val state = rememberGallery(repo, cache, companyId, galleryScope, refreshKey)
    val actions = rememberGalleryActions(repo, companyId, onNotice, onReported = { refreshKey++ })

    fun loadMore() {
        val current = (state as? LoadState.Ready)?.value ?: return
        val cursor = current.nextCursor ?: return
        if (loadingMore) return
        loadingMore = true
        scope.launch {
            try {
                val page = repo.gallery(companyId, galleryScope, cursor)
                val latest = cache.flowOf<GallerySnapshot>(cacheKey).value ?: current
                val seen = latest.items.mapTo(HashSet()) { it.id }
                cache.put(
                    cacheKey,
                    GallerySnapshot(
                        items = latest.items + page.data.filter { it.id !in seen },
                        nextCursor = page.next_cursor,
                    ),
                )
            } catch (cause: Exception) {
                onNotice(cause.userMessage(locale))
            } finally {
                loadingMore = false
            }
        }
    }

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(
                    Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = t("common.back"),
                )
            }
            Column(Modifier.weight(1f)) {
                Text(
                    t("thread.photosAndFiles"),
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    contactName,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        SegmentedControl(
            segments = GalleryView.entries.map { Segment(it, t(it.labelKey)) },
            selected = view,
            onSelect = { view = it },
            fill = true,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
        )

        when (val current = state) {
            is LoadState.Loading -> CenteredLoading()
            is LoadState.Failed -> LoadError(current.message, onRetry = { refreshKey++ })
            is LoadState.Ready -> {
                val nextCursor = current.value.nextCursor
                val rows = galleryItemsFor(view, current.value.items)
                if (rows.isEmpty()) {
                    // Honest empty state; with older pages unloaded the copy
                    // says "yet loaded" and offers the next page.
                    Column(
                        Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        EmptyState(
                            title = when {
                                view == GalleryView.Images && nextCursor != null ->
                                    t("thread.noPhotosLoaded")

                                view == GalleryView.Images ->
                                    t("thread.noPhotosYet")

                                nextCursor != null -> t("thread.noFilesLoaded")
                                else -> t("thread.noFilesYet")
                            },
                            icon = Icons.Outlined.PhotoLibrary,
                            size = EmptyStateSize.Panel,
                        )
                        if (nextCursor != null) LoadMoreRow(loadingMore, ::loadMore)
                    }
                } else if (view == GalleryView.Images) {
                    ImagesGrid(
                        items = rows,
                        nextCursor = nextCursor,
                        loadingMore = loadingMore,
                        onLoadMore = ::loadMore,
                        onOpen = actions.open,
                        onReport = actions.report,
                    )
                } else {
                    FilesList(
                        items = rows,
                        nextCursor = nextCursor,
                        loadingMore = loadingMore,
                        onLoadMore = ::loadMore,
                        onOpen = actions.open,
                        onReport = actions.report,
                        mintOriginal = actions.mintOriginal,
                    )
                }
            }
        }
    }
}

/** What a photo or file in a gallery can do. */
internal class GalleryActions(
    val open: (GalleryItem) -> Unit,
    val report: (GalleryItem) -> Unit,
    val mintOriginal: suspend (GalleryItem) -> String,
)

/** Opening, saving and reporting an item, with the viewer and the question they need. */
@Composable
internal fun rememberGalleryActions(
    repo: MessagingRepository,
    companyId: String,
    onNotice: (String) -> Unit,
    onReported: () -> Unit,
): GalleryActions {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // Read in composition, used from a plain function and a coroutine below,
    // neither of which is a place a @Composable lookup can go.
    val locale = LocalAppLocale.current
    val noAppForFile = t("thread.noAppForFile")
    val reportFailed = t("thread.reportFileFailed")
    var viewing by remember { mutableStateOf<GalleryItem?>(null) }
    // #317: the file the crew member is about to report, and whether the call
    // is in flight. Null means no dialog.
    var reporting by remember { mutableStateOf<GalleryItem?>(null) }
    var reportInFlight by remember { mutableStateOf(false) }

    fun open(item: GalleryItem) {
        if (isGalleryImage(item) || mmsKindOf(item.content_type) == MmsKind.Video) {
            viewing = item
            return
        }
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, item.url.toUri()))
        } catch (_: Exception) {
            onNotice(noAppForFile)
        }
    }

    viewing?.let { item ->
        val type = item.content_type ?: "image/jpeg"
        AttachmentViewer(
            label = galleryItemLabel(item, locale),
            contentType = type,
            fileName = item.file_name ?: attachmentFileName(type),
            preview = item.url.takeIf { isGalleryImage(item) },
            mintOriginal = { repo.attachmentUrl(companyId, item.id, "original").url },
            onClose = { viewing = null },
        )
    }

    // #317: reporting affects EVERYONE, so it asks first.
    //
    // One beat, not a form. An accidental tap that pulls a customer's photo out
    // of the whole crew's view is worth confirming; anything longer and the
    // person hesitates, and hesitating is how somebody opens the file instead
    // of flagging it.
    reporting?.let { target ->
        ConfirmDialog(
            title = t("thread.reportFileTitle"),
            body = t("thread.reportFileBody", "name" to galleryItemLabel(target, locale)),
            confirmLabel = if (reportInFlight) t("thread.reporting") else t("thread.reportFile"),
            onConfirm = {
                reportInFlight = true
                scope.launch {
                    runCatching { repo.reportAttachment(companyId, target.id) }
                        .onSuccess {
                            reportInFlight = false
                            reporting = null
                            onReported()
                        }
                        .onFailure {
                            reportInFlight = false
                            reporting = null
                            onNotice(reportFailed)
                        }
                }
            },
            onDismiss = { reporting = null },
            confirmEnabled = !reportInFlight,
        )
    }

    return GalleryActions(
        open = ::open,
        report = { reporting = it },
        mintOriginal = { repo.attachmentUrl(companyId, it.id, "original").url },
    )
}

/** A gallery's newest page over whatever was loaded before, from the cache first. */
@Composable
internal fun rememberGallery(
    repo: MessagingRepository,
    cache: StoreCache,
    companyId: String,
    galleryScope: GalleryScope,
    refreshKey: Int,
): LoadState<GallerySnapshot> {
    val cacheKey = CacheKeys.gallery(companyId, galleryScope.id)
    return rememberCacheFirst(cache = cache, key = cacheKey, refreshKey = refreshKey) {
        // Fresh page 1, keeping any older pages the user had already loaded so
        // scroll-back survives the return trip (and their resume cursor too).
        val page = repo.gallery(companyId, galleryScope)
        val freshIds = page.data.mapTo(HashSet()) { it.id }
        val prior = cache.flowOf<GallerySnapshot>(cacheKey).value
        val older = prior?.items?.filter { it.id !in freshIds }.orEmpty()
        GallerySnapshot(
            items = page.data + older,
            nextCursor = if (older.isEmpty() || prior == null) page.next_cursor
            else prior.nextCursor,
        )
    }
}

/** Cached gallery state (#176): accumulated pages + the resume cursor. */
internal data class GallerySnapshot(
    val items: List<GalleryItem>,
    val nextCursor: String?,
)

@Composable
private fun ImagesGrid(
    items: List<GalleryItem>,
    nextCursor: String?,
    loadingMore: Boolean,
    onLoadMore: () -> Unit,
    onOpen: (GalleryItem) -> Unit,
    onReport: (GalleryItem) -> Unit,
) {
    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            horizontal = 12.dp,
            vertical = 8.dp,
        ),
        modifier = Modifier.fillMaxSize(),
    ) {
        items(items, key = { it.id }) { item ->
            GalleryPhoto(item, onOpen, onReport)
        }
        if (nextCursor != null) {
            item(key = "load-more", span = { androidx.compose.foundation.lazy.grid.GridItemSpan(3) }) {
                LoadMoreRow(loadingMore, onLoadMore)
            }
        }
    }
}

@Composable
private fun FilesList(
    items: List<GalleryItem>,
    nextCursor: String?,
    loadingMore: Boolean,
    onLoadMore: () -> Unit,
    onOpen: (GalleryItem) -> Unit,
    onReport: (GalleryItem) -> Unit,
    mintOriginal: suspend (GalleryItem) -> String,
) {
    LazyColumn(Modifier.fillMaxSize()) {
        items(items, key = { it.id }) { item ->
            GalleryFileRow(item, onOpen, onReport, mintOriginal)
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        if (nextCursor != null) {
            item(key = "load-more") { LoadMoreRow(loadingMore, onLoadMore) }
        }
    }
}

/** One photo, square. A tap opens it, a long press reports it. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun GalleryPhoto(
    item: GalleryItem,
    onOpen: (GalleryItem) -> Unit,
    onReport: (GalleryItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    AsyncImage(
        model = item.url,
        contentDescription = galleryItemLabel(item, LocalAppLocale.current),
        contentScale = ContentScale.Crop,
        modifier = modifier
            .aspectRatio(1f)
            .clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            // #317: a thumbnail has no room for a menu, and long-press
            // is what a phone user already reaches for on one.
            .combinedClickable(
                onClick = { onOpen(item) },
                onLongClick = { onReport(item) },
                onLongClickLabel = t("thread.reportPhotoAction"),
            ),
    )
}

/** One file or video: what it is, how big, when, and its save and report. */
@Composable
internal fun GalleryFileRow(
    item: GalleryItem,
    onOpen: (GalleryItem) -> Unit,
    onReport: (GalleryItem) -> Unit,
    mintOriginal: suspend (GalleryItem) -> String,
) {
    val label = galleryItemLabel(item, LocalAppLocale.current)
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { onOpen(item) }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val video = mmsKindOf(item.content_type) == MmsKind.Video
        Icon(
            if (video) Icons.Outlined.PlayArrow else Icons.AutoMirrored.Filled.InsertDriveFile,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Large),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val meta = timedText { time ->
                listOfNotNull(
                    gallerySizeLabel(item.size_bytes),
                    time(item.created_at).takeIf { it.isNotEmpty() },
                ).joinToString(", ")
            }
            Text(
                meta.visible,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.spokenAs(meta),
            )
        }
        if (!video) {
            val type = item.content_type.orEmpty()
            AttachmentSaveButton(
                type,
                item.file_name ?: attachmentFileName(type),
                mintOriginal = { mintOriginal(item) },
            )
        }
        var menuOpen by rememberSaveable(item.id) { mutableStateOf(false) }
        Box {
            IconButton(onClick = { menuOpen = true }) {
                Icon(
                    Icons.Default.MoreVert,
                    contentDescription = t(
                        "thread.fileActions",
                        "name" to label,
                    ),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(
                    text = { Text(t("thread.reportThisFile")) },
                    onClick = {
                        menuOpen = false
                        onReport(item)
                    },
                )
            }
        }
    }
}

@Composable
private fun LoadMoreRow(loadingMore: Boolean, onLoadMore: () -> Unit) {
    Box(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (loadingMore) {
            LoadingIndicator()
        } else {
            SecondaryButton(onClick = onLoadMore, compact = true) { Text(t("thread.loadMore")) }
        }
    }
}
