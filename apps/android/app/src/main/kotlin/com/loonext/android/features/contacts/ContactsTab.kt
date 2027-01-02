package com.loonext.android.features.contacts

import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.BesideOrUnder
import com.loonext.android.ui.common.DropdownMenu
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ActiveFilterChip
import androidx.compose.material.icons.outlined.People
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.SearchField
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.ActiveFilterChips
import com.loonext.android.ui.common.CheckRow
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.ListFilterButton
import com.loonext.android.ui.common.RefreshBox
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import com.loonext.android.core.model.canDeleteRecords
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.contacts.ContactImport
import com.loonext.android.core.contacts.ContactImportKind
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.contacts.ImportColumns
import com.loonext.android.core.contacts.VCardProperties
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ImportResult
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.DuplicatePair
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Tag
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.DsChip
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.ScreenTitle
import androidx.core.content.ContextCompat
import com.loonext.android.features.contacts.device.ContentResolverDeviceContacts
import com.loonext.android.features.contacts.device.DeviceContactListRow
import com.loonext.android.features.contacts.device.deviceContactRows
import com.loonext.android.features.contacts.device.filterDeviceContacts
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.features.shell.LocalShellPageActive
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.selectableRow
import com.loonext.android.ui.common.BlockedBadge
import com.loonext.android.ui.common.OptedOutBadge
import com.loonext.android.ui.common.PickedMark
import com.loonext.android.ui.common.pickedRowColor
import com.loonext.android.ui.common.stepsAside
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberCsvSave
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.rememberModalBottomSheetState
import com.loonext.android.core.contacts.ImportNames
import com.loonext.android.features.settings.PillTone
import com.loonext.android.features.settings.StatusPill
import com.loonext.android.features.settings.plain
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberListFromTop
import com.loonext.android.ui.common.showOpen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val IMPORT_ROWS_SHOWN = 5

private val IMPORT_FILE_TYPES =
    arrayOf("text/*", "text/vcard", "text/x-vcard", "application/csv", "application/vnd.ms-excel")

/** One finished import, kept with its kind so skipped rows label honestly. */
internal data class ImportReport(
    val kind: ContactImportKind,
    val result: ImportResult,
    /** Who the rows the server mentions are, from [ImportNames]. */
    val names: Map<Int, String> = emptyMap(),
)

/**
 * #248 round 3 — a picked CSV waiting for somebody to say what its columns are.
 *
 * Nothing is uploaded until this is answered. A plain class rather than a `data
 * class` on purpose, here and in the two below: it carries the file's BYTES, and
 * a generated `equals` over a ByteArray compares references anyway while a
 * generated `hashCode` would walk two megabytes every time Compose asked.
 */
private class ColumnStep(
    val fileName: String,
    val bytes: ByteArray,
    val plan: ImportColumns.Plan,
)

private data class PickedFile(val kind: ContactImportKind, val name: String, val bytes: ByteArray)

/** The same, at the vCard door: properties these cards carry that we do not read. */
private class PropertyStep(
    val fileName: String,
    val bytes: ByteArray,
    val properties: List<VCardProperties.Property>,
)

/**
 * One whole file the server refused, kept so the refusal can be READ rather than
 * glimpsed — and, when this app could read the file, answered again.
 */
private class ImportRefusal(
    val kind: ContactImportKind,
    val fileName: String,
    val bytes: ByteArray,
    /** The server's own sentence, verbatim — it is the only thing that says why. */
    val message: String,
    /**
     * The columns of this file, when it parsed. Present means the per-column
     * question can be asked again: "missing `phone` column" and "the do-not-text
     * column carries values it cannot read" are both answered by declaring
     * differently, and re-picking the file to change one answer is how somebody
     * decides to go and use a laptop instead.
     */
    val plan: ImportColumns.Plan?,
)

/**
 * The cached contacts list (#176): every page loaded so far plus its cursor,
 * cached as ONE value under [CacheKeys.contacts] so returning to the tab
 * restores the full scroll depth instantly. Internal so the shell warmer can
 * prefetch the default (empty-query) entry.
 */
internal data class ContactsSnapshot(val rows: List<Contact>, val nextCursor: String?)

/**
 * Contacts: debounced name/phone search over the cursor-paginated list,
 * create-contact sheet (NANP-validated), row tap → [ContactDetailScreen],
 * CSV export (respecting the live search, saved where the user picks), and
 * owner/admin CSV + vCard imports with a per-row skipped-rows report.
 *
 * [onOpenConversation]/[onComposeNew] are shell callbacks into #153's thread
 * and compose screens; affordances that need them stay hidden until wired.
 * [me] gates import to owner/admin — when the shell doesn't pass it, the tab
 * resolves it once via GET /v1/me.
 */
@Composable
fun ContactsTab(
    graph: AppGraph,
    companyId: String,
    modifier: Modifier = Modifier,
    me: Me? = null,
    onOpenContact: ((contactId: String) -> Unit)? = null,
    onComposeNew: ((contactId: String) -> Unit)? = null,
    /** #459: text a raw number — a device contact has no contact id yet. */
    onComposeTo: ((phone: String) -> Unit)? = null,
    onOpenBlockedNumbers: (() -> Unit)? = null,
) {
    val mutations = remember(companyId) { ContactMutations(graph.api, BuildConfig.API_URL) }
    var listRefresh by remember(companyId) { mutableIntStateOf(0) }
    LaunchedEffect(companyId) {
        graph.realtime.events.filter { it.event == "contact.changed" }.collectLatest {
            // Somebody typing in one customer saves every second or so.
            delay(1_000)
            listRefresh++
        }
    }
    LaunchedEffect(companyId) { graph.realtime.reconnected.collect { listRefresh++ } }
    ResyncOnResume(companyId) { listRefresh++ }

    // Role for the import gate. Quiet resolve when the shell didn't pass me;
    // until it lands the import affordance simply isn't there yet.
    var resolvedMe by remember(companyId) { mutableStateOf(me) }
    LaunchedEffect(companyId) {
        if (resolvedMe == null) {
            runCatching { graph.meRepo.me() }.onSuccess { resolvedMe = it }
        }
    }
    val role = resolvedMe?.memberships?.firstOrNull { it.company_id == companyId }?.role
    val canImport = MemberRole.atLeast(role, MemberRole.ADMIN)

    // Contact detail is a ROUTE above the shell now (founder mandate: nothing
    // pushed shows the pill nav) — this tab is only ever the list.
    ContactListScreen(
        graph = graph,
        mutations = mutations,
        companyId = companyId,
        canImport = canImport,
        canTag = MemberRole.has(role, Capability.CONVERSATIONS_NOTE),
        canDelete = canDeleteRecords(role),
        canExport = MemberRole.has(role, Capability.CONTACTS_BULK),
        callerIdName = resolvedMe?.display_name.orEmpty(),
        refreshKey = listRefresh,
        onRefresh = { listRefresh++ },
        onOpenContact = { onOpenContact?.invoke(it) },
        onComposeTo = { onComposeTo?.invoke(it) },
        onOpenBlockedNumbers = onOpenBlockedNumbers?.takeIf { MemberRole.has(role, Capability.CONVERSATIONS_NOTE) },
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ContactListScreen(
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    canImport: Boolean,
    canTag: Boolean,
    canDelete: Boolean,
    canExport: Boolean,
    callerIdName: String,
    refreshKey: Int,
    onRefresh: () -> Unit,
    onOpenContact: (String) -> Unit,
    onComposeTo: (String) -> Unit,
    onOpenBlockedNumbers: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    // #228: the export/import callbacks below run outside composition.
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()

    var query by rememberSaveable(companyId) { mutableStateOf("") }
    var sort by rememberSaveable(companyId) { mutableStateOf("name") }
    var debouncedQ by remember(companyId) { mutableStateOf("") }
    var loadingMore by remember(companyId, sort) { mutableStateOf(false) }
    var refreshing by remember(companyId) { mutableStateOf(false) }

    var createOpen by remember { mutableStateOf(false) }
    // #459: the phone's own address book, shown as its own group below the
    // crew's. Loaded ONCE into memory when access is granted; the filter runs
    // locally because these rows never leave the phone.
    var deviceGranted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) ==
                PackageManager.PERMISSION_GRANTED,
        )
    }
    var deviceRows by remember { mutableStateOf<List<DeviceContactListRow>>(emptyList()) }
    var deviceExpanded by rememberSaveable { mutableStateOf(false) }
    var addFromDevice by remember { mutableStateOf<DeviceContactListRow?>(null) }
    val deviceContactsPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted -> deviceGranted = granted }
    LaunchedEffect(deviceGranted) {
        if (!deviceGranted) {
            deviceRows = emptyList()
            return@LaunchedEffect
        }
        deviceRows = runCatching {
            withContext(Dispatchers.IO) {
                deviceContactRows(ContentResolverDeviceContacts(context).loadContacts())
            }
        }.getOrDefault(emptyList())
    }
    // The consent question, asked before the file screen opens and again for every file.
    var askingConsent by remember { mutableStateOf(false) }
    var importing by remember { mutableStateOf(false) }
    var importReport by remember { mutableStateOf<ImportReport?>(null) }
    // #248 B1 — a whole file the server refused, held so the refusal can be READ
    // rather than glimpsed. Plain `remember`, never `rememberSaveable`: this
    // carries up to two megabytes of CSV, and a saveable would put that through
    // a Bundle and end the process on a TransactionTooLargeException. Losing the
    // sheet to a rotation is the correct trade — the file is still on the phone.
    var importRefusal by remember { mutableStateOf<ImportRefusal?>(null) }
    // #248 round 3 — a picked file waiting to be declared. Nothing reaches the
    // wire until one of these is answered, which is why they sit between the
    // picker and `upload` rather than beside it. Same `remember` reasoning as
    // above: both hold the file's bytes.
    var columnStep by remember { mutableStateOf<ColumnStep?>(null) }
    var propertyStep by remember { mutableStateOf<PropertyStep?>(null) }

    LaunchedEffect(query) {
        if (query.isNotEmpty()) delay(250)
        debouncedQ = query.trim()
    }

    // #291: the active field filter, and the definitions the chips are built
    // from. Read once per workspace — they are the same for every list, and an
    // empty list is the honest state both for a workspace that defined none
    // and for a read that failed: the chips simply do not appear.
    var fieldFilter by remember(companyId) { mutableStateOf<Pair<String, String>?>(null) }
    var filterSheetOpen by remember { mutableStateOf(false) }
    // #695: narrow to one workspace tag. Live like the field filter: the cached
    // list is everybody, and serving it under a tag would show people who do
    // not carry it.
    var tagFilter by remember(companyId) { mutableStateOf<String?>(null) }
    var workspaceTags by remember(companyId) { mutableStateOf<List<Tag>>(emptyList()) }
    LaunchedEffect(companyId, refreshKey) {
        runCatching { mutations.tags(companyId) }.onSuccess { workspaceTags = it.data }
    }
    var blockedPhones by remember(companyId) { mutableStateOf<Set<String>>(emptySet()) }
    LaunchedEffect(companyId, refreshKey) {
        runCatching { MessagingRepository(graph.api).blockedSenders(companyId) }
            .onSuccess { rows -> blockedPhones = rows.mapTo(mutableSetOf()) { it.phone_e164 } }
    }
    val narrowed = fieldFilter != null || tagFilter != null
    var fieldDefs by remember(companyId) { mutableStateOf<List<ContactFieldDef>>(emptyList()) }
    LaunchedEffect(companyId) {
        runCatching { graph.contactsRepo.contactFields(companyId) }
            .onSuccess { fieldDefs = it.data }
    }

    // #176 cache-first: the default (empty-query) list renders instantly from
    // StoreCache on every revisit; refreshKey bumps revalidate silently. The
    // revalidate re-walks cursors to the depth already cached so a background
    // refresh never truncates pages the user has loaded.
    val defaultKey = CacheKeys.contacts(companyId, sort = sort)
    val useCachedList = debouncedQ.isEmpty() && !narrowed

    suspend fun fetchPage(cursor: String? = null): Page<Contact> = graph.contactsRepo.contacts(
        companyId,
        q = debouncedQ.ifEmpty { null },
        cursor = cursor,
        limit = 50,
        field = fieldFilter?.first,
        value = fieldFilter?.second,
        tagId = tagFilter,
        sort = sort,
    )

    // One fetch body shared by the cache-first revalidate and pull-to-refresh
    // so both re-walk cursors to the depth already cached.
    suspend fun fetchDefaultSnapshot(): ContactsSnapshot {
        val target = graph.storeCache.flowOf<ContactsSnapshot>(defaultKey).value?.rows?.size ?: 0
        var page = graph.contactsRepo.contacts(companyId, limit = 50, sort = sort)
        var all = page.data
        while (page.next_cursor != null && all.size < target) {
            page = graph.contactsRepo.contacts(companyId, cursor = page.next_cursor, limit = 50, sort = sort)
            all = all + page.data
        }
        return ContactsSnapshot(all, page.next_cursor)
    }

    val defaultState = rememberCacheFirst(
        cache = graph.storeCache,
        key = defaultKey,
        refreshKey = refreshKey,
    ) { fetchDefaultSnapshot() }

    // Typed searches stay live (never cached): results replace in place, and
    // the previously shown rows hold while a new query is in flight — same
    // semantics as before #176.
    var searchSnapshot by remember(companyId, sort, fieldFilter, tagFilter) { mutableStateOf<ContactsSnapshot?>(null) }
    var searchState by remember(companyId, sort, fieldFilter, tagFilter) { mutableStateOf<LoadState<Unit>>(LoadState.Loading) }
    LaunchedEffect(companyId, debouncedQ, fieldFilter, tagFilter, sort, refreshKey) {
        // #291: a FILTER is live too. The cached list is everybody, so serving
        // it under an active filter would show every contact as though they
        // matched — the same failure the search path guards against below.
        if (useCachedList) {
            searchSnapshot = null
            searchState = LoadState.Loading
            return@LaunchedEffect
        }
        try {
            val page = fetchPage()
            searchSnapshot = ContactsSnapshot(page.data, page.next_cursor)
            searchState = LoadState.Ready(Unit)
        } catch (cause: Exception) {
            if (searchSnapshot == null) {
                searchState = LoadState.Failed(cause.userMessage(locale))
            } else {
                snackbar.showSnackbar(cause.userMessage(locale))
            }
        }
    }

    val defaultSnapshot = (defaultState as? LoadState.Ready)?.value
    // A FAILED search must never fall through to the unfiltered list: that
    // rendered every contact in the workspace as though they matched the query
    // (and `snapshot != null` below reported it as Ready, so the failure was
    // invisible). Falling back while a search is merely IN FLIGHT is still
    // correct — that is the "hold the previous rows while typing" behaviour.
    val searchFailed =
        (debouncedQ.isNotEmpty() || narrowed) &&
            searchSnapshot == null &&
            searchState is LoadState.Failed
    val snapshot = when {
        useCachedList -> defaultSnapshot
        searchFailed -> null
        // #291: a FILTERED list never falls through to the unfiltered one,
        // even mid-flight. Holding the previous rows is right while somebody
        // types — the rows shown were a real answer a moment ago — but under a
        // new filter the previous rows are precisely what was excluded.
        narrowed -> searchSnapshot
        else -> searchSnapshot ?: defaultSnapshot
    }
    val rows = snapshot?.rows ?: emptyList()
    val nextCursor = snapshot?.nextCursor
    val state: LoadState<Unit> = when {
        snapshot != null -> LoadState.Ready(Unit)
        !useCachedList -> searchState
        defaultState is LoadState.Failed -> LoadState.Failed(defaultState.message)
        else -> LoadState.Loading
    }

    val saves = rememberSaves(graph)
    val selection = remember(companyId, locale) {
        ContactSelection(
            mutations = mutations,
            deletion = RecordDeletionRepository(graph.api),
            companyId = companyId,
            scope = scope,
            saves = saves,
            snackbar = snackbar,
            locale = locale,
            onChanged = onRefresh,
        )
    }
    // Only what is on screen: a contact that a new search or filter hid is not changed.
    val picked = rows.filter { it.id in selection.ids }
    val selecting = selection.isPicking
    var merging by remember { mutableStateOf<DuplicatePair?>(null) }

    // Two contacts that look like one person, for people who can merge them. Nobody asked for
    // this, so nobody is told when it doesn't load.
    var duplicates by remember(companyId) { mutableStateOf<List<DuplicatePair>>(emptyList()) }
    var duplicatesKey by remember { mutableIntStateOf(0) }
    LaunchedEffect(companyId, canImport, duplicatesKey) {
        if (!canImport) return@LaunchedEffect
        duplicates = runCatching { mutations.duplicates(companyId).data }.getOrDefault(emptyList())
    }
    val showsDuplicates = duplicates.isNotEmpty() && !narrowed && debouncedQ.isEmpty()
    val listState = rememberListFromTop(if (showsDuplicates) "duplicates" else rows.firstOrNull()?.id)
    // Saved, because the system's file screen can close this app behind it.
    var exportingIds by rememberSaveable { mutableStateOf<List<String>>(emptyList()) }
    val canPick = canTag || canDelete || canExport
    BackHandler(enabled = selecting && LocalShellPageActive.current, onBack = selection::clear)

    // Load-more appends into the cached snapshot (or the live search one) so
    // a return visit restores every loaded page.
    fun appendPage(page: Page<Contact>) {
        if (useCachedList) {
            val base = graph.storeCache.flowOf<ContactsSnapshot>(defaultKey).value?.rows.orEmpty()
            graph.storeCache.put(defaultKey, ContactsSnapshot(base + page.data, page.next_cursor))
        } else {
            searchSnapshot = ContactsSnapshot(
                searchSnapshot?.rows.orEmpty() + page.data,
                page.next_cursor,
            )
        }
    }

    // Pull-to-refresh: the same silent write-through revalidate a refreshKey
    // bump performs, awaited here only so the indicator is honest about when
    // the refetch actually settles. Data on screen never blanks.
    fun manualRefresh() {
        if (refreshing) return
        refreshing = true
        scope.launch {
            try {
                if (useCachedList) {
                    graph.storeCache.put(defaultKey, fetchDefaultSnapshot())
                } else {
                    val page = fetchPage()
                    searchSnapshot = ContactsSnapshot(page.data, page.next_cursor)
                    searchState = LoadState.Ready(Unit)
                }
            } catch (cause: Exception) {
                snackbar.showSnackbar(cause.userMessage(locale))
            } finally {
                refreshing = false
            }
        }
    }

    fun describe(uri: Uri): Pair<String, Long> = describeDocument(context, uri)

    val csv = rememberCsvSave(
        load = {
            if (exportingIds.isEmpty()) {
                mutations.exportCsv(companyId, debouncedQ.ifEmpty { null }, tagFilter, fieldFilter)
            } else {
                mutations.exportPicked(companyId, exportingIds)
            }
        },
    ) { cause ->
        snackbar.showSnackbar(
            when {
                cause == null -> AppStrings.translate(locale, "contactsTasks.contactsExported")
                cause is ApiException -> cause.userMessage(locale)
                else -> AppStrings.translate(locale, "contactsTasks.exportFailed")
            },
        )
    }

    /**
     * THE one place a bulk import is posted, for both doors and for the retry
     * after a refusal.
     *
     * The claim is written once per door and nowhere else in this screen. It is
     * only reachable from a file the attestation sheet let through the picker,
     * or from a retry of that same file, so it is always somebody's deliberate
     * tick — and a literal outside this function would be another way to make
     * somebody else's consent claim, which is the whole of #226 and #248.
     */
    suspend fun upload(
        kind: ContactImportKind,
        fileName: String,
        bytes: ByteArray,
        /**
         * What this file's columns (CSV) or properties (.vcf) were declared to
         * be, already in the shared wire form. One list rather than two because
         * the KIND already decides which field name it travels under, and a
         * second parameter would be a second thing to get wrong.
         */
        declarations: List<String>,
        replaceDetails: Boolean = false,
    ) {
        importing = true
        val progress = scope.launch {
            snackbar.showSnackbar(
                AppStrings.translate(locale, "contactsTasks.importing"),
                duration = SnackbarDuration.Indefinite,
            )
        }
        try {
            val result = when (kind) {
                ContactImportKind.CSV -> mutations.importCsv(
                    companyId,
                    fileName,
                    bytes,
                    attested = true,
                    columns = declarations,
                    replaceDetails = replaceDetails,
                )
                ContactImportKind.VCARD -> mutations.importVcard(
                    companyId,
                    fileName,
                    bytes,
                    attested = true,
                    properties = declarations,
                    replaceDetails = replaceDetails,
                )
            }
            progress.cancel()
            val names = withContext(Dispatchers.Default) {
                ImportNames.of(kind, bytes, declarations, result)
            }
            importReport = ImportReport(kind, result, names)
            haptics.confirm()
            onRefresh()
        } catch (cause: Exception) {
            // #248 B1 — `validation_failed` is the server having READ this file
            // and found something a person has to change, and it answers in
            // paragraphs: which column, why it stopped, and the three ways out.
            // A Snackbar truncates that to a line and takes it away again, so
            // the one refusal in the product somebody MUST read in full was the
            // one they could not. Branching on the CODE, never on the sentence.
            // Everything else — no network, signed out, too many imports — is
            // weather or permissions, and a Snackbar carries those fine.
            progress.cancel()
            val api = cause as? ApiException
            if (api?.code == ApiErrorCode.VALIDATION_FAILED) {
                importRefusal = ImportRefusal(
                    kind = kind,
                    fileName = fileName,
                    bytes = bytes,
                    message = api.message,
                    // Read from the FILE, not from the message. Parsing column
                    // names back out of the server's prose would make this
                    // screen break the day somebody rewords a sentence, and the
                    // file is right here. Off the main thread: this walks every
                    // cell of a file that may be two megabytes.
                    plan = if (kind == ContactImportKind.CSV) {
                        withContext(Dispatchers.Default) { ImportColumns.plan(bytes) }
                    } else {
                        null
                    },
                )
            } else {
                snackbar.showSnackbar(cause.userMessage(locale))
            }
        } finally {
            importing = false
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        importing = true
        scope.launch {
            val picked = try {
                val (name, size) = describe(uri)
                if (size > ContactImportKind.entries.maxOf { it.maxBytes }) {
                    snackbar.showSnackbar(ContactImport.tooLargeMessage(ContactImport.kindOf(name), locale))
                    null
                } else {
                    val bytes = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    } ?: throw IllegalStateException("no stream")
                    val kind = ContactImport.kindOf(name, bytes)
                    if (bytes.size > kind.maxBytes) {
                        snackbar.showSnackbar(ContactImport.tooLargeMessage(kind, locale))
                        null
                    } else {
                        PickedFile(kind, name, bytes)
                    }
                }
            } catch (cause: Exception) {
                snackbar.showSnackbar(cause.userMessage(locale))
                null
            }
            importing = false
            if (picked == null) return@launch
            val (kind, name, bytes) = picked
            // #248 round 3 — THE DECLARATION STEP. A picked file does not upload;
            // it becomes a question. Off the main thread, because both of these
            // walk a file that may be megabytes.
            when (kind) {
                ContactImportKind.CSV -> {
                    val plan = withContext(Dispatchers.Default) { ImportColumns.plan(bytes) }
                    // THE ROW CAP IS CHECKED BEFORE THE COLUMNS, which mirrors the
                    // server's own ordering and is a courtesy rather than a gate:
                    // the server refuses an over-cap file on its row count before
                    // it looks at a single column, so asking about twelve columns
                    // first would collect twelve answers and throw them away. This
                    // can only ever end in the server's refusal — it never lets a
                    // file through — and a file that will not parse (`plan` null)
                    // takes the same road, because the sentence explaining it is
                    // the server's to write.
                    if (plan == null || plan.rowCount > ContactImport.MAX_ROWS) {
                        upload(kind, name, bytes, emptyList())
                    } else {
                        columnStep = ColumnStep(name, bytes, plan)
                    }
                }
                ContactImportKind.VCARD -> {
                    val properties =
                        withContext(Dispatchers.Default) { VCardProperties.review(bytes) }
                    // Also for cards with nothing to ask about: replacing what is on file is chosen there.
                    propertyStep = PropertyStep(name, bytes, properties)
                }
            }
        }
    }

    /** Only the consent sheet calls this, so no press reaches a file without the question. */
    fun pickImportFile() = importLauncher.launch(IMPORT_FILE_TYPES)

    if (filterSheetOpen) {
        ContactFilterSheet(
            sort = sort,
            onSort = { sort = it },
            defs = fieldDefs,
            tags = workspaceTags,
            active = fieldFilter,
            onChange = { fieldFilter = it },
            activeTag = tagFilter,
            onTagChange = { tagFilter = it },
            onDismiss = { filterSheetOpen = false },
        )
    }

    var barHeight by remember { mutableStateOf(0.dp) }
    Box(modifier.fillMaxSize()) {
        Column(
            Modifier
                .fillMaxSize()
                .padding(horizontal = 18.dp),
        ) {
            val nobodyYet = state is LoadState.Ready && rows.isEmpty() && query.isBlank() && debouncedQ.isEmpty() && !narrowed
            ContactsHeader(
                isPicking = selecting,
                onSelect = selection::start.takeIf { canPick && rows.isNotEmpty() },
                // With nobody on the list, the page has this button itself.
                onImport = { askingConsent = true }.takeIf { canImport && !nobodyYet },
                isImporting = importing,
                onExport = {
                    exportingIds = emptyList()
                    csv.start("contacts.csv")
                }.takeIf { canExport && rows.isNotEmpty() },
                isExporting = csv.isSaving,
                onOpenBlockedNumbers = onOpenBlockedNumbers,
            )
            Spacer(Modifier.height(14.dp))
            if (!nobodyYet) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SearchField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = t("contactsTasks.searchNameOrNumber"),
                        fieldLabel = t("contactsTasks.searchNameOrNumber"),
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(6.dp))
                    ListFilterButton(
                        count = listOfNotNull(fieldFilter, tagFilter).size,
                        onClick = { filterSheetOpen = true },
                    )
                }
            }
            val fieldChipLabel = fieldFilter?.let { fieldFilterChipLabel(fieldDefs, it) }
            val tagChipLabel = tagFilter?.let { id ->
                workspaceTags.firstOrNull { it.id == id }?.name ?: t("settingsMore.tagsTitle")
            }
            // Nothing else on the screen says why the names aren't in order.
            val sortChip = CONTACT_SORTS.find { (value, _) -> value == sort && value != "name" }
                ?.let { (_, key) -> t(key) }
                ?.let { ActiveFilterChip(it, removeLabel = t("contactsTasks.sortRemoveAria", "label" to it)) { sort = "name" } }
            ActiveFilterChips(
                chips = listOfNotNull(
                    sortChip.takeIf { !nobodyYet },
                    tagChipLabel?.let { ActiveFilterChip(it) { tagFilter = null } },
                    fieldChipLabel?.let { ActiveFilterChip(it) { fieldFilter = null } },
                ),
                onClearAll = {
                    sort = "name"
                    fieldFilter = null
                    tagFilter = null
                },
                modifier = Modifier.padding(top = 8.dp),
            )
            Spacer(Modifier.height(14.dp))

            when (val current = state) {
                is LoadState.Loading ->
                    // First-fetch stand-in in the real row grammar: one shared
                    // paper card of avatar rows, same outer radius as the list.
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(22.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        SkeletonList(rows = 8, avatar = true)
                    }

                is LoadState.Failed ->
                    LoadError(current.message, onRetry = onRefresh)

                is LoadState.Ready -> {
                    if (rows.isEmpty()) {
                        Column(
                            Modifier.fillMaxSize(),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            EmptyState(
                                title = when {
                                    debouncedQ.isNotBlank() ->
                                        t("contactsTasks.noMatchesFor", "query" to debouncedQ)
                                    // #291: NOT the no-contacts-yet line. Under
                                    // an active filter those customers are
                                    // excluded, not missing, and "they're added
                                    // automatically" reads as having none.
                                    narrowed ->
                                        "${t(CONTACT_FILTER_EMPTY_TITLE)}. " +
                                            t(CONTACT_FILTER_EMPTY_BODY)
                                    else -> t("contactsTasks.contactsEmpty")
                                },
                                icon = Icons.Outlined.People,
                                action = if (nobodyYet && canImport) {
                                    {
                                        SecondaryButton(onClick = { askingConsent = true }, enabled = !importing) {
                                            Text(t("contactsTasks.importContacts"))
                                        }
                                    }
                                } else {
                                    null
                                },
                                size = EmptyStateSize.Panel,
                            )
                        }
                    } else {
                        RefreshBox(
                            isRefreshing = refreshing,
                            onRefresh = ::manualRefresh,
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            LazyColumn(
                                Modifier.fillMaxSize(),
                                state = listState,
                                // Room for the round button, so it never sits on the last row.
                                contentPadding = PaddingValues(bottom = maxOf(96.dp, barHeight)),
                            ) {
                                if (showsDuplicates) {
                                    item(key = "duplicates") {
                                        DuplicateContacts(
                                            duplicates,
                                            onOpen = { merging = it },
                                            modifier = Modifier.stepsAside(selecting),
                                        )
                                    }
                                }
                                itemsIndexed(rows, key = { _, contact -> contact.id }) { index, contact ->
                                    // Rows share one paper card: round only the
                                    // outer corners so dividers read as hairlines.
                                    val top = if (index == 0) 22.dp else 0.dp
                                    val bottom = if (index == rows.lastIndex) 22.dp else 0.dp
                                    val isPicked = contact.id in selection.ids
                                    Surface(
                                        color = pickedRowColor(isPicked),
                                        contentColor = MaterialTheme.colorScheme.onSurface,
                                        shape = RoundedCornerShape(
                                            topStart = top,
                                            topEnd = top,
                                            bottomStart = bottom,
                                            bottomEnd = bottom,
                                        ),
                                        modifier = Modifier.animateItem(),
                                    ) {
                                        Column {
                                            ContactRow(
                                                contact,
                                                onClick = {
                                                    if (selecting) {
                                                        selection.toggle(contact.id)
                                                    } else {
                                                        onOpenContact(contact.id)
                                                    }
                                                },
                                                onHold = { selection.toggle(contact.id) }.takeIf { canPick },
                                                isPicked = isPicked.takeIf { selecting },
                                                blocked = contact.phone_e164 in blockedPhones,
                                            )
                                            if (index != rows.lastIndex) {
                                                RowDivider(Modifier.padding(horizontal = 15.dp))
                                            }
                                        }
                                    }
                                }
                                if (nextCursor != null) {
                                    item(key = "load-more") {
                                        Box(
                                            Modifier
                                                .animateItem()
                                                .fillMaxWidth()
                                                .padding(vertical = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            SecondaryButton(
                                                enabled = !loadingMore,
                                                onClick = {
                                                    loadingMore = true
                                                    scope.launch {
                                                        try {
                                                            appendPage(fetchPage(nextCursor))
                                                        } catch (cause: Exception) {
                                                            snackbar.showSnackbar(
                                                                cause.userMessage(locale),
                                                            )
                                                        } finally {
                                                            loadingMore = false
                                                        }
                                                    }
                                                },
                                                compact = true,
                                            ) {
                                                Text(
                                                    if (loadingMore) {
                                                        t("contactsTasks.loading")
                                                    } else {
                                                        t("contactsTasks.loadMore")
                                                    },
                                                )
                                            }
                                        }
                                    }
                                }
                                // #459 — the phone's own address book, its
                                // own group below the crew's. Never merged:
                                // four hundred personal numbers above forty
                                // shared ones would bury the thing the product
                                // is for.
                                // #547: every match, not the first fifty. The
                                // preview cap below is this layout's decision
                                // and applies only while the group is collapsed.
                                // They carry no tags or answers, so a filter has nothing to find there.
                                val deviceMatches =
                                    if (narrowed) emptyList() else filterDeviceContacts(deviceRows, debouncedQ)
                                val deviceVisible =
                                    if (deviceExpanded || debouncedQ.isNotEmpty()) {
                                        deviceMatches
                                    } else {
                                        deviceMatches.take(DEVICE_PREVIEW_ROWS)
                                    }
                                if (!deviceGranted && !narrowed) {
                                    item(key = "device-header") {
                                        ShowPhoneContactsRow(
                                            enabled = !selecting,
                                            onShow = {
                                                haptics.tap()
                                                deviceContactsPermission.launch(Manifest.permission.READ_CONTACTS)
                                            },
                                            modifier = Modifier.animateItem().padding(top = 18.dp),
                                        )
                                    }
                                } else if (deviceVisible.isNotEmpty()) {
                                    item(key = "device-header") {
                                        SectionHeader(
                                            t("contactsTasks.onThisPhone"),
                                            Modifier.animateItem().padding(top = 26.dp),
                                        )
                                    }
                                }
                                itemsIndexed(
                                    deviceVisible,
                                    key = { _, row -> "device-" + row.id },
                                ) { index, row ->
                                    val top = if (index == 0) 22.dp else 0.dp
                                    val bottom =
                                        if (index == deviceVisible.lastIndex) 22.dp else 0.dp
                                    Surface(
                                        color = MaterialTheme.colorScheme.surface,
                                        shape = RoundedCornerShape(
                                            topStart = top,
                                            topEnd = top,
                                            bottomStart = bottom,
                                            bottomEnd = bottom,
                                        ),
                                        modifier = Modifier.animateItem(),
                                    ) {
                                        Column {
                                            DeviceContactRowItem(
                                                row = row,
                                                isPicking = selecting,
                                                onText = {
                                                    haptics.tap()
                                                    onComposeTo(row.number)
                                                },
                                                onAdd = {
                                                    haptics.tap()
                                                    addFromDevice = row
                                                },
                                            )
                                            if (index != deviceVisible.lastIndex) {
                                                RowDivider(Modifier.padding(horizontal = 15.dp))
                                            }
                                        }
                                    }
                                }
                                if (
                                    deviceGranted &&
                                    debouncedQ.isEmpty() &&
                                    !deviceExpanded &&
                                    deviceMatches.size > DEVICE_PREVIEW_ROWS
                                ) {
                                    item(key = "device-more") {
                                        Box(
                                            Modifier
                                                .animateItem()
                                                .fillMaxWidth()
                                                .padding(vertical = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            SecondaryButton(onClick = { deviceExpanded = true }, compact = true) {
                                                Text(t("contactsTasks.showAllFromPhone"))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        // #732: New contact is the tab's one main action, the shared button.
        if (!selecting) {
            if (canTag) MainActionButton(
                icon = Icons.Outlined.PersonAdd,
                contentDescription = t("contactsTasks.newContact"),
                onClick = { createOpen = true },
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 18.dp, bottom = 10.dp),
            )
        } else {
            ContactSelectionBar(
                selection = selection,
                picked = picked,
                shown = rows,
                tags = workspaceTags,
                canTag = canTag,
                canMerge = canImport,
                canDelete = canDelete,
                canExport = canExport,
                exporting = csv.isSaving,
                onExport = {
                    exportingIds = picked.map { it.id }
                    csv.start("contacts.csv")
                },
                onMerge = { merging = it },
                onHeight = { barHeight = it },
                modifier = Modifier.padding(horizontal = 18.dp),
                menuForOne = { contact, extras, isOpen, onDismiss ->
                    ContactRecordMenu(
                        contact = contact,
                        expanded = isOpen,
                        onDismiss = onDismiss,
                        extras = extras,
                        graph = graph,
                        mutations = mutations,
                        companyId = companyId,
                        canWrite = canTag,
                        canDelete = canDelete,
                        callerIdName = callerIdName,
                        onText = onComposeTo,
                        onChanged = onRefresh,
                        onMessage = { scope.launch { snackbar.showSnackbar(it) } },
                        onDeleted = {
                            selection.clear()
                            scope.launch {
                                snackbar.showContactTrashUndo(graph, companyId, contact.id, locale, onRefresh)
                            }
                        },
                    )
                },
            )
        }
        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = barHeight))
    }

    fun showSaved(contact: Contact) {
        // Seed the detail cache so the contact opens instantly.
        graph.storeCache.put(CacheKeys.contact(companyId, contact.id), contact)
        onRefresh()
        // Only a number that was already on file has somebody who changed it.
        if (contact.updated_by_user_id == null) {
            onOpenContact(contact.id)
            return
        }
        scope.launch {
            snackbar.showOpen(
                AppStrings.translate(
                    locale,
                    "contactsTasks.contactUpdated",
                    mapOf("name" to (contact.name?.ifBlank { null } ?: formatPhone(contact.phone_e164))),
                ),
                AppStrings.translate(locale, "common.open"),
            ) { onOpenContact(contact.id) }
        }
    }

    if (createOpen) {
        CreateContactSheet(
            mutations = mutations,
            companyId = companyId,
            onCreated = { contact ->
                createOpen = false
                showSaved(contact)
            },
            onDismiss = { createOpen = false },
        )
    }

    addFromDevice?.let { row ->
        CreateContactSheet(
            mutations = mutations,
            companyId = companyId,
            onCreated = { contact ->
                addFromDevice = null
                showSaved(contact)
            },
            onDismiss = { addFromDevice = null },
            prefillPhone = row.number,
            prefillName = row.name,
        )
    }

    merging?.let { pair ->
        MergeContactsDialog(
            repo = mutations,
            companyId = companyId,
            pair = pair,
            find = { id, phone ->
                rows.find { it.id == id }
                    ?: graph.contactsRepo.contacts(companyId, q = phone.removePrefix("+1")).data.find { it.id == id }
            },
            onDismiss = { merging = null },
            onMerged = { result, foldedId ->
                merging = null
                duplicatesKey++
                selection.merged(result, foldedId)
            },
        )
    }

    if (askingConsent) {
        ImportConsentSheet(
            onDismiss = { askingConsent = false },
            onAttested = {
                askingConsent = false
                pickImportFile()
            },
        )
    }

    val report = importReport
    if (report != null) {
        ImportReportSheet(report = report, onDismiss = { importReport = null })
    }

    columnStep?.let { step ->
        ImportColumnsSheet(
            columns = step.plan.columns,
            onDismiss = { columnStep = null },
            onConfirm = { declarations, replaceDetails ->
                columnStep = null
                scope.launch {
                    upload(ContactImportKind.CSV, step.fileName, step.bytes, declarations, replaceDetails)
                }
            },
        )
    }

    propertyStep?.let { step ->
        ImportPropertiesSheet(
            properties = step.properties,
            onDismiss = { propertyStep = null },
            onConfirm = { declarations, replaceDetails ->
                propertyStep = null
                scope.launch {
                    upload(ContactImportKind.VCARD, step.fileName, step.bytes, declarations, replaceDetails)
                }
            },
        )
    }

    importRefusal?.let { refusal ->
        ImportRefusedSheet(
            refusal = refusal,
            onDismiss = { importRefusal = null },
            // Back to the same question, never a resend of the same answer: the
            // refusal is dropped and the per-column sheet opens on the file's
            // own default guess again, so every retry is a complete declaration
            // made by a person.
            onEditColumns = refusal.plan?.let { plan ->
                {
                    importRefusal = null
                    columnStep = ColumnStep(refusal.fileName, refusal.bytes, plan)
                }
            },
        )
    }
}

/** How many device rows show before "Show all from this phone". */
private const val DEVICE_PREVIEW_ROWS = 5

/** The rest are counted: "+2". */
private const val ROW_TAGS_SHOWN = 2

@Composable
private fun ContactsHeader(
    isPicking: Boolean,
    onSelect: (() -> Unit)?,
    onImport: (() -> Unit)?,
    isImporting: Boolean,
    onExport: (() -> Unit)?,
    isExporting: Boolean,
    onOpenBlockedNumbers: (() -> Unit)?,
) {
    var menuOpen by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp).heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ScreenTitle(t("contactsTasks.contactsTitle"), Modifier.weight(1f))
        if (listOfNotNull(onSelect, onImport, onExport, onOpenBlockedNumbers).isEmpty()) return@Row
        Box(Modifier.stepsAside(isPicking)) {
            PaperIconButton(Icons.Outlined.MoreVert, t("thread.more"), onClick = { menuOpen = true })
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                @Composable
                fun Item(label: String, enabled: Boolean = true, onClick: () -> Unit) = DropdownMenuItem(
                    text = { Text(label) },
                    enabled = enabled,
                    onClick = {
                        menuOpen = false
                        onClick()
                    },
                )
                onSelect?.let { Item(t("contactsTasks.selectContact"), onClick = it) }
                onImport?.let {
                    Item(
                        t(if (isImporting) "contactsTasks.importing" else "contactsTasks.importContacts"),
                        enabled = !isImporting,
                        onClick = it,
                    )
                }
                onExport?.let {
                    Item(
                        t(if (isExporting) "contactsTasks.exporting" else "contactsTasks.exportAction"),
                        enabled = !isExporting,
                        onClick = it,
                    )
                }
                onOpenBlockedNumbers?.let { Item(t("settingsMore.sectionBlockedNumbers"), onClick = it) }
            }
        }
    }
}

/**
 * Asks for the phone's own contacts where they would show. Never at launch: a permission
 * somebody declines before seeing what it is for stays declined.
 */
@Composable
private fun ShowPhoneContactsRow(enabled: Boolean, onShow: () -> Unit, modifier: Modifier = Modifier) {
    PaperCard(modifier.fillMaxWidth()) {
        ItemRow(
            t("contactsTasks.showPhoneContacts"),
            modifier = Modifier.padding(horizontal = 15.dp),
            detail = plain(t("contactsTasks.stayOnPhone")),
            enabled = enabled,
            onOpen = onShow,
        )
    }
}

/**
 * One row of the phone's own address book.
 *
 * Tapping it TEXTS them, because that is what this product does and because a
 * device contact has no detail screen here to open — it is not ours. The
 * trailing action pulls them into the crew's shared book, carrying the name the
 * phone already had, which is the whole difference between adding a contact and
 * retyping one.
 */
@Composable
private fun DeviceContactRowItem(
    row: DeviceContactListRow,
    /** Only the crew's own contacts can be picked. */
    isPicking: Boolean,
    onText: () -> Unit,
    onAdd: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = !isPicking, onClick = onText)
            .padding(start = 15.dp, end = 6.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                row.name,
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
            CopyablePhoneNumber(
                row.number,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
        IconButton(onClick = onAdd, modifier = Modifier.stepsAside(isPicking)) {
            Icon(
                Icons.Outlined.PersonAdd,
                contentDescription = t("contactsTasks.addToContacts", "name" to row.name),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}


/** The width a row with a number and its date needs, at the usual text size. */
private const val NUMBER_AND_DATE = 235f

@Composable
internal fun ContactRow(
    contact: Contact,
    onClick: () -> Unit,
    /** Null where there is nothing they may do with the ones they pick. */
    onHold: (() -> Unit)?,
    /** Null outside of picking, when the row opens the contact. */
    isPicked: Boolean? = null,
    blocked: Boolean = false,
) {
    val phone = formatPhone(contact.phone_e164)
    val name = contact.name?.ifBlank { null } ?: phone
    val haptics = rememberHaptics()
    Row(
        Modifier
            .selectableRow(selecting = isPicked != null, selected = isPicked == true)
            .fillMaxWidth()
            .combinedClickable(
                onClick = onClick,
                onLongClick = onHold?.let { hold ->
                    {
                        haptics.tick()
                        hold()
                    }
                },
                onLongClickLabel = t("contactsTasks.selectContact").takeIf { onHold != null },
            )
            .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        if (isPicked == null) {
            InitialsAvatar(name, 40.dp, shape = RoundedCornerShape(14.dp), glyph = 12.5.sp)
        } else {
            PickedMark(isPicked, 40.dp)
        }
        val small = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp)
        val quiet = MaterialTheme.colorScheme.onSurfaceVariant
        val largeText = isLargeText()

        @Composable
        fun LastActive() = contact.last_activity_at?.let {
            // Holding a row picks it, so the time isn't pressed on its own.
            Timestamp(it, textStyle = small, color = quiet, pressable = false)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                FlowRow(
                    Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        name,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        maxLines = if (largeText) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (blocked) BlockedBadge()
                    if (contact.opted_out) OptedOutBadge()
                    val tags = contact.tags.take(ROW_TAGS_SHOWN)
                    tags.forEachIndexed { index, tag ->
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DsChip(
                                tag.name,
                                Modifier.weight(1f, fill = false),
                                container = MaterialTheme.colorScheme.surfaceContainer,
                                content = quiet,
                            )
                            // Beside the last tag, so it never starts a line of its own.
                            if (index == tags.lastIndex && contact.tags.size > tags.size) {
                                Text(
                                    t("inbox.tagOverflow", "count" to "${contact.tags.size - tags.size}"),
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                    color = quiet,
                                )
                            }
                        }
                    }
                }
                if (name == phone && !largeText) LastActive()
            }
            if (name == phone && largeText) LastActive()
            // Without a name, the number is the title already.
            if (name != phone) {
                // A number and the longest date fit side by side in text that is only a little larger.
                val isNarrow = LocalConfiguration.current.screenWidthDp / LocalDensity.current.fontScale < NUMBER_AND_DATE
                BesideOrUnder(::LastActive, isUnder = largeText && isNarrow) { place ->
                    Text(
                        phone,
                        style = small,
                        color = quiet,
                        maxLines = 1,
                        modifier = place.copyPhoneNumberOnHold(contact.phone_e164, onClick),
                    )
                }
            }
        }
    }
}

/**
 * Create a contact by hand: US/CA phone with NANP formatting (the strict
 * shared-module port validates before the server's authoritative pass), plus
 * optional name/address/notes. POST /v1/contacts upserts on the phone, so
 * re-adding an existing number just lands on the same row.
 */
@Composable
internal fun CreateContactSheet(
    mutations: ContactMutations,
    companyId: String,
    onCreated: (Contact) -> Unit,
    onDismiss: () -> Unit,
    prefillPhone: String = "",
    /**
     * #459: the name the phone already had for this person. Filling it is the
     * whole difference between pulling a device contact into the shared book
     * and retyping it — Smart Defaults, on the one field we actually know.
     */
    prefillName: String = "",
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var phone by remember { mutableStateOf(prefillPhone) }
    var name by remember { mutableStateOf(prefillName) }
    var address by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // #228: read in composition — the save below is a coroutine, and the
    // failure it reports is read by the person holding the phone.
    val locale = LocalAppLocale.current

    val normalized = Nanp.normalize(phone)
    // Red only once somebody has left a number unfinished, not while they are typing it.
    var wasOnPhone by remember { mutableStateOf(false) }
    var hasLeftPhone by remember { mutableStateOf(false) }

    AppSheet(
        onDismissRequest = onDismiss,
        // Half open, the buttons would be under the edge of the screen.
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        closesOnTouch = phone == prefillPhone && name == prefillName && address.isEmpty() && notes.isEmpty(),
    ) {
        // Keyboard: AppSheet's pinned contentWindowInsets already ime-pad the
        // sheet (#199) - a local imePadding here would be a consumed no-op
        // and is forbidden by ImeContractLintTest.
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(t("contactsTasks.newContact"), style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(
                value = phone,
                onValueChange = {
                    phone = it
                    error = null
                },
                label = { Text(t("contactsTasks.phoneField")) },
                placeholder = { Text("(416) 555-0123") },
                singleLine = true,
                isError = hasLeftPhone && phone.isNotEmpty() && normalized == null,
                supportingText = {
                    if (phone.isNotEmpty() && normalized == null) {
                        Text(t("contactsTasks.nanpHint"))
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                modifier = Modifier.fillMaxWidth().onFocusChanged {
                    if (it.isFocused) wasOnPhone = true else hasLeftPhone = wasOnPhone
                    if (!it.isFocused) Nanp.normalize(phone)?.let { number -> phone = formatPhone(number) }
                },
            )
            OutlinedTextField(
                value = name,
                onValueChange = { name = it.take(CONTACT_NAME_MAX) },
                label = { Text(t("contactsTasks.nameField")) },
                placeholder = { Text(t("contactsTasks.optional")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = address,
                onValueChange = { address = it.take(CONTACT_ADDRESS_MAX) },
                label = { Text(t("contactsTasks.address")) },
                placeholder = { Text(t("contactsTasks.optional")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it.take(CONTACT_NOTES_MAX) },
                label = { Text(t("contactsTasks.notesField")) },
                placeholder = { Text(t("contactsTasks.optional")) },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
            if (error != null) {
                Text(
                    error.orEmpty(),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Spacer(Modifier.weight(1f))
                SecondaryButton(onClick = onDismiss) { Text(t("common.cancel")) }
                Button(
                    enabled = normalized != null && !saving,
                    onClick = {
                        val phoneE164 = normalized ?: return@Button
                        saving = true
                        error = null
                        scope.launch {
                            try {
                                val created = mutations.create(
                                    companyId = companyId,
                                    phoneE164 = phoneE164,
                                    name = name.trim().ifEmpty { null },
                                    address = address.trim().ifEmpty { null },
                                    notes = notes.trim().ifEmpty { null },
                                )
                                haptics.confirm()
                                onCreated(created)
                            } catch (cause: Exception) {
                                error = cause.userMessage(locale)
                            } finally {
                                saving = false
                            }
                        }
                    },
                ) {
                    Text(
                        if (saving) {
                            t("contactsTasks.adding")
                        } else {
                            t("contactsTasks.addContact")
                        },
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

/**
 * #248 - the claim, made once per file, before the file screen opens. The box starts empty and
 * the button waits for it: an answer filled in for somebody is no answer. Its words are the legal
 * record, so they are never shortened here.
 */
@Composable
private fun ImportConsentSheet(onDismiss: () -> Unit, onAttested: () -> Unit) {
    var attested by remember { mutableStateOf(false) }
    ImportSheet(t("contactsTasks.importContacts"), onDismiss) {
        Text(
            ContactImport.limitsLine(LocalAppLocale.current),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
        CheckRow(
            t(ContactImport.Copy.ATTESTATION),
            checked = attested,
            onCheckedChange = { attested = it },
            modifier = Modifier.padding(top = 12.dp),
        )
        SheetButtons(onDismiss) {
            Button(enabled = attested, onClick = onAttested) { Text(t(ContactImport.Copy.CONTINUE)) }
        }
    }
}

/** The frame every step of an import has. It scrolls, so the buttons stay in reach on a small screen. */
@Composable
private fun ImportSheet(
    title: String,
    onDismiss: () -> Unit,
    /** Stays in view under what scrolls. */
    footer: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    AppSheet(
        onDismissRequest = onDismiss,
        // Half open, the footer would be under the edge of the screen.
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = footer != null),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = if (footer == null) 24.dp else 0.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.asHeading())
            content()
        }
        footer?.invoke(this)
    }
}

@Composable
private fun SheetButtons(onCancel: () -> Unit, main: @Composable () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(top = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
    ) {
        SecondaryButton(onClick = onCancel) { Text(t("common.cancel")) }
        main()
    }
}

/**
 * #248 - the server refused this whole file, in its own words, which this app never parses.
 * [onEditColumns] opens the question again from the file's own guess, for a CSV this app could read:
 * most refusals are answered by saying something else about a column.
 */
@Composable
private fun ImportRefusedSheet(
    refusal: ImportRefusal,
    onDismiss: () -> Unit,
    onEditColumns: (() -> Unit)?,
) {
    ImportSheet(t(ContactImport.Refusal.TITLE), onDismiss) {
        Text(
            refusal.message,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 8.dp),
        )
        Row(
            Modifier.fillMaxWidth().padding(top = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
        ) {
            SecondaryButton(onClick = onDismiss) { Text(t(ContactImport.Refusal.CLOSE)) }
            onEditColumns?.let { edit ->
                Button(onClick = edit) { Text(t(ContactImport.Refusal.EDIT_COLUMNS)) }
            }
        }
    }
}

/**
 * #248 - every column of the picked file, answered before anything is uploaded.
 *
 * Each one is drawn, recognised or not, with what it holds: a header such as "Status" says nothing
 * until somebody sees "unsubscribed" under it. A guess is filled in and can be changed. A column
 * nobody recognised stays empty, because only a person may say that it doesn't matter. "Skip the
 * rest" and the button are under the list, so every column is seen before either can be pressed.
 */
@Composable
internal fun ImportColumnsSheet(
    columns: List<ImportColumns.Column>,
    onDismiss: () -> Unit,
    onConfirm: (declarations: List<String>, replaceDetails: Boolean) -> Unit,
) {
    var answers by remember(columns) {
        mutableStateOf(columns.associate { it.index to it.guess })
    }
    var replaceDetails by remember(columns) { mutableStateOf(false) }
    val answered = columns.count { answers[it.index] != null }
    // A contact has one of each. The server refuses this too; saying it here saves the upload.
    val duplicated = answers.values
        .filterNotNull()
        .filter { it != ImportColumns.ACTION_IGNORE }
        .groupingBy { it }
        .eachCount()
        .entries
        .firstOrNull { it.value > 1 }
        ?.key
    val complete = answered == columns.size && duplicated == null
    val locale = LocalAppLocale.current
    // A sign on every row would say nothing.
    val isAnyRecognised = columns.any { it.guess != null }

    ImportSheet(t(ContactImport.Columns.TITLE), onDismiss) {
        for (column in ImportColumns.sheetRows(columns)) {
            val action = answers[column.index]
            ImportFieldRow(
                name = ContactImport.Columns.headerLabel(column.index, column.header, locale),
                isUnknown = isAnyRecognised && column.guess == null && action == null,
                values = column.values,
                total = column.total,
                options = ImportColumns.ACTIONS.map {
                    SelectOption(it, ContactImport.Columns.actionLabel(it, locale))
                },
                selected = action,
                note = t(ContactImport.Columns.DO_NOT_TEXT_NOTE).takeIf { action == ImportColumns.FIELD_OPTED_OUT },
                onSelect = { answers = answers + (column.index to it) },
            )
            RowDivider()
        }
        SkipTheRest(columns.size - answered) {
            answers = ImportColumns.skipTheRest(columns.map { it.index }, answers)
        }
        CheckRow(t("contactsTasks.replaceExistingDetails"), replaceDetails, onCheckedChange = { replaceDetails = it })
        if (!complete) {
            // The button below is off, and this says which of the two things is missing. Only two
            // answers alike is a mistake.
            ImportHint(
                duplicated?.let { ContactImport.Columns.duplicateHint(it, locale) }
                    ?: t(ContactImport.Columns.UNANSWERED_HINT),
                isProblem = duplicated != null,
            )
        }
        SheetButtons(onDismiss) {
            Button(
                enabled = complete,
                onClick = {
                    onConfirm(
                        // One without an answer is left out, and the server then refuses the file.
                        // Never filled in here: that would dismiss a column nobody looked at.
                        columns.mapNotNull { column ->
                            answers[column.index]?.let { action ->
                                ImportColumns.format(
                                    ImportColumns.Declaration(
                                        index = column.index,
                                        action = action,
                                        header = column.header,
                                    ),
                                )
                            }
                        },
                        replaceDetails,
                    )
                },
            ) {
                Text(t(ContactImport.Columns.CONFIRM))
            }
        }
    }
}

/**
 * One column or property: what the file calls it, what it holds, and one control that says what it
 * is. The control goes under the name only where the two don't fit side by side.
 */
@Composable
private fun ImportFieldRow(
    name: String,
    isUnknown: Boolean,
    /** Different values in file order, at most [ImportColumns.VALUE_CEILING] of them. */
    values: List<String>,
    /** How many there really are. */
    total: Int,
    options: List<SelectOption<String>>,
    selected: String?,
    note: String?,
    onSelect: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var showAll by remember(values) { mutableStateOf(false) }
    val hasMore = total > 1
    Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                Modifier
                    .weight(1f)
                    .widthIn(min = 120.dp)
                    .then(
                        if (hasMore) {
                            Modifier.clickable(
                                onClickLabel = if (showAll) {
                                    t(ContactImport.Columns.SHOW_FEWER_VALUES_LABEL)
                                } else {
                                    ContactImport.Columns.showAllValuesLabel(total, locale)
                                },
                            ) { showAll = !showAll }
                        } else {
                            Modifier
                        },
                    ),
            ) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(name, style = MaterialTheme.typography.bodyLarge)
                    if (isUnknown) {
                        StatusPill(
                            t(ContactImport.Columns.NEEDS_ANSWER),
                            PillTone.Warn,
                            icon = Icons.Outlined.WarningAmber,
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        ContactImport.Columns.exampleLine(values, total, isWhole = showAll, locale),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = if (showAll) Int.MAX_VALUE else 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (hasMore) {
                        Icon(
                            if (showAll) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }
            SelectField(
                options = options,
                selected = selected,
                placeholder = t(ContactImport.Columns.CHOOSE),
                label = name,
                onSelect = onSelect,
            )
        }
        if (note != null) {
            Text(
                note,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

/** One press for the last few, for somebody who has just gone past each of them. */
@Composable
private fun SkipTheRest(unanswered: Int, onSkip: () -> Unit) {
    if (unanswered < 2) return
    SecondaryButton(onClick = onSkip, compact = true, modifier = Modifier.padding(top = 4.dp)) {
        Text(t(ContactImport.Columns.SKIP_THE_REST))
    }
}

@Composable
private fun ImportHint(text: String, isProblem: Boolean = false) = Text(
    text,
    style = MaterialTheme.typography.bodySmall,
    color = if (isProblem) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = Modifier.padding(top = 8.dp).announcesChanges(),
)

/**
 * #248 - the same question for a vCard. A phone writes "asked us to stop" into a note, a category or
 * the type beside a number, and this import reads none of those. There is no guess to fill in.
 * Cards with nothing to ask about still come here, to choose whether they replace what is on file.
 */
@Composable
internal fun ImportPropertiesSheet(
    properties: List<VCardProperties.Property>,
    onDismiss: () -> Unit,
    onConfirm: (declarations: List<String>, replaceDetails: Boolean) -> Unit,
) {
    var answers by remember(properties) { mutableStateOf(emptyMap<String, String>()) }
    var replaceDetails by remember(properties) { mutableStateOf(false) }
    val complete = answers.size == properties.size
    val locale = LocalAppLocale.current

    ImportSheet(
        t(if (properties.isEmpty()) "contactsTasks.importContacts" else ContactImport.Properties.TITLE),
        onDismiss,
    ) {
        properties.forEach { property ->
            val action = answers[property.name]
            ImportFieldRow(
                name = ContactImport.Properties.nameLabel(property.name, locale),
                isUnknown = false,
                values = property.values,
                total = property.total,
                options = VCardProperties.actions(property.name).map {
                    SelectOption(it, ContactImport.Properties.actionLabel(it, locale))
                },
                selected = action,
                note = t(ContactImport.Properties.DO_NOT_TEXT_NOTE)
                    .takeIf { action == VCardProperties.ACTION_OPTED_OUT },
                onSelect = { answers = answers + (property.name to it) },
            )
            RowDivider()
        }
        SkipTheRest(properties.size - answers.size) {
            answers = ImportColumns.skipTheRest(properties.map { it.name }, answers)
        }
        CheckRow(t("contactsTasks.replaceExistingDetails"), replaceDetails, onCheckedChange = { replaceDetails = it })
        if (!complete) ImportHint(t(ContactImport.Properties.UNANSWERED_HINT))
        SheetButtons(onDismiss) {
            Button(
                enabled = complete,
                onClick = {
                    onConfirm(
                        // Left out when unanswered, for the same reason as a column.
                        properties.mapNotNull { property ->
                            answers[property.name]?.let { VCardProperties.format(property.name, it) }
                        },
                        replaceDetails,
                    )
                },
            ) {
                Text(t(ContactImport.Properties.CONFIRM))
            }
        }
    }
}

/**
 * What the file did, in one line, then only what somebody has to look at. It opens once, so what
 * the server reported about a person is either here or nowhere.
 */
@Composable
internal fun ImportReportSheet(report: ImportReport, onDismiss: () -> Unit) {
    val result = report.result
    val locale = LocalAppLocale.current
    ImportSheet(
        ContactImport.resultLine(result.imported, result.updated, locale),
        onDismiss,
        footer = {
            Button(
                onClick = onDismiss,
                modifier = Modifier.align(Alignment.End).padding(horizontal = 18.dp, vertical = 12.dp),
            ) {
                Text(t("contactsTasks.done"))
            }
        },
    ) {
        // #248 - these people did arrive, and stay blocked: they had asked this business to stop.
        // First, because a row that was left out can be fixed in the file and this can't.
        if (result.consent_refused > 0) {
            ImportReportPart(ContactImport.staysOptedOutTitle(result.consent_refused, locale)) {
                Text(
                    t("contactsTasks.importAskedToStop"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 4.dp),
                )
                ImportRowList(
                    rows = result.consent_refusals,
                    report = report,
                    hasReason = false,
                    total = result.consent_refused,
                )
            }
        }
        if (result.errors.isNotEmpty()) {
            ImportReportPart(t("contactsTasks.importLeftOut")) {
                ImportRowList(rows = result.errors, report = report)
            }
        }
        if (result.detail_warnings.isNotEmpty()) {
            ImportReportPart(t("contactsTasks.importDetailWarnings")) {
                ImportRowList(rows = result.detail_warnings, report = report)
            }
        }
    }
}

@Composable
private fun ImportReportPart(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp)) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(bottom = 2.dp).asHeading(),
        )
        content()
    }
}

/**
 * Who, with the reason under it. Somebody without a name is their number, or "Row 12" or "Card 12".
 * Folded after [IMPORT_ROWS_SHOWN]. [total] is the server's own count, which can be more than it
 * listed; the difference is always said.
 */
@Composable
private fun ImportRowList(
    rows: List<ImportResult.ImportRowError>,
    report: ImportReport,
    hasReason: Boolean = true,
    total: Int = rows.size,
) {
    val locale = LocalAppLocale.current
    var showAll by remember(rows) { mutableStateOf(false) }
    val shown = if (showAll) rows else rows.take(IMPORT_ROWS_SHOWN)
    shown.forEach { row ->
        val who = report.names[row.row]
            ?: ContactImport.numberIn(row.reason)?.let(::formatPhone)
            ?: "${t(report.kind.rowWord)} ${row.row}"
        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Text(who, style = MaterialTheme.typography.bodyMedium)
            if (hasReason) {
                Text(
                    ContactImport.reasonLine(row.reason, locale),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
    if (rows.size > shown.size) {
        SecondaryButton(onClick = { showAll = true }, compact = true) {
            Text(t("contactsTasks.showMoreTasks", "count" to "${rows.size - shown.size}"))
        }
    } else {
        ContactImport.overflowLine(total, shown.size, locale)?.let { line ->
            Text(
                line,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 2.dp),
            )
        }
    }
}

/** Resolve a picked document's display name and size via the resolver. */
private fun describeDocument(context: Context, uri: Uri): Pair<String, Long> {
    var name = "import"
    var size = -1L
    runCatching {
        context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIndex >= 0) name = cursor.getString(nameIndex) ?: name
                if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) {
                    size = cursor.getLong(sizeIndex)
                }
            }
        }
    }
    return name to size
}
