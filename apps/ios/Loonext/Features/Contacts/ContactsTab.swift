import SwiftUI
import UIKit

/// One finished import, kept with its kind so a row without a name is called what it is.
struct ImportReport: Identifiable {
    let id = UUID()
    let kind: ContactImportKind
    let result: ImportResult
    /// Who the rows the server mentions are, from `ImportNames`.
    let names: [Int: String]
}

/// One import the server refused outright: nothing was written.
///
/// #248. The refusal that matters names the columns nobody accounted for and asks for a person
/// to look at them, which doesn't fit in a notice that goes away by itself.
private struct ImportRefusal: Identifiable {
    let id = UUID()
    /// The server's sentence, printed exactly as it arrived. It names the
    /// columns in the file's own spelling, and rewording it here would mean
    /// picking those names back out of prose — a parse that breaks silently the
    /// first time the sentence changes, taking the answer to "which column?"
    /// with it.
    let message: String
}

/// What Undo does while `notice` is on screen. A later notice never wears it.
private struct NoticeUndo {
    let notice: String
    /// What to say once it is undone, when the list coming back does not say it.
    var doneNotice: String?
    let run: @MainActor () async throws -> Void
}

/// Contacts: debounced name/phone search over the cursor-paginated list,
/// create-contact sheet (NANP-validated), row tap → `ContactDetailView`,
/// CSV export (respecting the live search, handed to the system share sheet
/// so it can be AirDropped/messaged/mailed or saved to Files), and
/// owner/admin CSV + vCard imports (fileImporter) with a
/// report of who was left out.
///
/// A row tap routes `AppRouter.openContactId` up to the shell, which pushes
/// `ContactDetailView` ABOVE the tab shell (#186 — no pill on the detail); the
/// shell also wires the detail's thread/compose callbacks. `me` gates import to
/// owner/admin — when the shell doesn't pass it, the tab resolves it once via
/// GET /v1/me.
@MainActor
struct ContactsTab: View {
    let graph: AppGraph
    let companyId: String
    var me: Me? = nil
    var onContactDeleted: ((String) -> Void)? = nil

    @ObservedObject private var router = AppRouter.shared

    @State private var query = ""
    @State private var sort = ContactsApi.defaultSort
    @State private var debouncedQ = ""
    @State private var state: LoadState<Void> = .loading
    @State private var rows: [Contact] = []
    @State private var nextCursor: String?
    @State private var loadingMore = false
    @State private var refreshKey = 0
    @State private var resolvedMe: Me?
    /// #291: the active field filter, and the definitions the chips come from.
    /// An empty list is the honest state both for a workspace that defined none
    /// and for a read that failed: the chips simply do not appear.
    @State private var fieldFilter: ContactFieldFilter?
    @State private var filterSheetOpen = false
    @State private var fieldDefs: [ContactFieldDef] = []
    /// #695: narrow to one workspace tag, and the tags the chips come from.
    @State private var tagFilter: String?
    @State private var workspaceTags: [Tag] = []
    @State private var blockedPhones: Set<String> = []
    @State private var noticeUndo: NoticeUndo?
    /// The ids being picked, or nil outside of picking.
    @State private var selection: Set<String>?
    @State private var mergingPicked: DuplicatePair?

    /// The filter, flattened for the `.task(id:)` key. Two nils and two empty
    /// strings all have to be distinguishable, or changing an answer would not
    /// re-run the load.
    private var filterKey: String {
        let tag = tagFilter ?? "-"
        guard let filter = fieldFilter else { return "-|\(tag)" }
        return "\(filter.key)=\(filter.value)|\(tag)"
    }

    private var loadKey: String {
        "\(companyId)|\(debouncedQ)|\(filterKey)|\(sort)|\(refreshKey)"
    }

    @State private var createOpen = false
    @State private var exporting = false
    @State private var exportedCsv: ExportedCsv?
    @State private var importing = false
    @State private var importPresented = false
    /// The file somebody chose, read once the sheet it was chosen on has gone.
    @State private var pickedFile: URL?
    /// #248: a picked file waiting on its consent attestation. Nothing is
    /// uploaded while this is set.
    @State private var importCandidate: ContactImportCandidate?
    @State private var importReport: ImportReport?
    /// #248: an import the server refused outright, held until it is read.
    @State private var importRefusal: ImportRefusal?
    @State private var notice: String?
    /// #712: the contact whose Opt out or Delete is waiting on its confirmation.
    @State private var listConfirmOptOut: Contact?
    @State private var listConfirmDelete: Contact?

    // #459: the phone's own address book, its own group below the crew's.
    // Loaded once into memory when access is granted; the filter runs locally
    // because these rows never leave the phone.
    @State private var deviceRows: [DeviceContactListRow] = []
    @State private var deviceAuthorized = DeviceContactsAccess.isAuthorized
    @State private var deviceExpanded = false
    @State private var addFromDevice: DeviceContactListRow?

    @Environment(\.appLocale) private var appLocale

    /// This screen's words. Short because the alternative is
    /// `AppStrings.translate(appLocale, …)` twenty times in one layout.
    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var mutations: ContactMutations {
        ContactMutations(
            api: graph.api,
            multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
        )
    }

    /// Role for the import gate. Quiet resolve when the shell didn't pass me;
    /// until it lands the import affordance simply isn't there yet.
    private var canImport: Bool {
        let current = me ?? resolvedMe
        let role = current?.memberships.first { $0.company_id == companyId }?.role
        return MemberRole.atLeast(role, required: MemberRole.admin)
    }

    /// #712: what this member may do to a contact, from the same role the import gate reads.
    private var listRole: String? {
        (me ?? resolvedMe)?.memberships.first { $0.company_id == companyId }?.role
    }

    private var canExport: Bool { MemberRole.has(listRole, Capability.contactsBulk) }

    /// The contact's one action list, without Open: pressing the row does that. The list row does
    /// not know whether the number is blocked, so Block is not offered here rather than
    /// offered on a guess; the contact's own screen has it.
    private func listActions(for contact: Contact) -> [RecordAction] {
        contactActions(
            ContactActionsInput(
                canOpen: true,
                optedOut: contact.opted_out,
                carrierEnforced: isCarrierEnforcedOptOut(contact.opt_out_source),
                blocked: nil,
                canWrite: MemberRole.has(listRole, Capability.conversationsNote),
                canDelete: RecordDeletion.canDelete(role: listRole),
                canExport: false
            )
        )
        .filter { $0.id != ContactActionId.open }
    }

    private func performListAction(_ actionId: String, for contact: Contact) {
        switch actionId {
        case ContactActionId.text:
            Haptics.tap()
            AppRouter.shared.composeTo = contact.phone_e164
        case ContactActionId.call:
            Haptics.tap()
            callFromList(contact)
        case ContactActionId.optOut:
            listConfirmOptOut = contact
        case ContactActionId.optIn:
            Task {
                do {
                    _ = try await mutations.revokeOptOut(companyId: companyId, contactId: contact.id)
                    refreshKey += 1
                } catch {
                    notice = error.userMessage
                }
            }
        case ContactActionId.delete:
            listConfirmDelete = contact
        default:
            break
        }
    }

    /// Mic first, then authorize: a denial never reserves the line.
    private func callFromList(_ contact: Contact) {
        let manager = CallsManager.get(graph: graph)
        let callerIdName = (me ?? resolvedMe)?.display_name ?? ""
        func place() {
            manager.start(companyId: companyId, callerIdName: callerIdName)
            Task {
                do {
                    try await manager.placeCall(
                        displayName: (contact.name?.isBlank ?? true)
                            ? formatPhone(contact.phone_e164)
                            : (contact.name ?? ""),
                        contactId: contact.id
                    )
                } catch {
                    notice = error.userMessage
                }
            }
        }
        if manager.hasMicPermission {
            place()
            return
        }
        Task {
            if await manager.requestMicPermission() {
                place()
            } else {
                notice = t("contactsTasks.micNeededToPlace")
            }
        }
    }

    var body: some View {
        // #186: a flat surface — a row tap routes UP to the shell's root stack
        // (`AppRouter.openContactId`), so the contact detail renders ABOVE the
        // tab shell with no pill (it used to push inside this tab).
        VStack(spacing: 0) {
            headerBar
            if !hasNobody {
                ContactsSearchRow(query: $query, filterCount: contactFilterCount) { filterSheetOpen = true }
                    .sheet(isPresented: $filterSheetOpen) { filterSheet }
                ActiveFilterChips(chips: contactFilterChips) {
                    sort = ContactsApi.defaultSort
                    fieldFilter = nil
                    tagFilter = nil
                }
            }
            if importing || exporting { workingLine }
            if let notice {
                HStack(spacing: 10) {
                    Text(notice)
                        .font(.golos(11.5))
                        .foregroundStyle(BrandColor.muted600)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let noticeUndo, notice == noticeUndo.notice {
                        Button(Toast.undoLabel(appLocale)) { takeBack(noticeUndo) }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 2)
            }
            content
        }
        .selectionBar(isShown: isSelecting) { selectionBar }
        .background(BrandColor.canvas.ignoresSafeArea())
        // #732: New contact is the tab's one main action, the shared button.
        .mainAction(
            systemImage: "person.badge.plus",
            label: t("contactsTasks.newContact"),
            isVisible: !isSelecting && MemberRole.has(listRole, Capability.conversationsNote)
        ) {
            createOpen = true
        }
        // A pushed contact detail popped — refetch so edits/opt-outs/deletes
        // made inside it show on return (the shell bumps this on pop).
        .onChange(of: router.contactsRevision) { _, _ in refreshKey += 1 }
        .task(id: companyId) {
            var refresh: Task<Void, Never>?
            for await event in await graph.realtime.events() where event.event == "contact.changed" {
                refresh?.cancel()
                refresh = Task {
                    // Somebody typing in one customer saves every second or so.
                    try? await Task.sleep(for: .seconds(1))
                    if !Task.isCancelled { refreshKey += 1 }
                }
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() { refreshKey += 1 }
        }
        .resyncOnForeground { refreshKey += 1 }
        .task(id: query) {
            // Debounce typing; an empty query applies immediately.
            if !query.isEmpty {
                try? await Task.sleep(for: .milliseconds(250))
                if Task.isCancelled { return }
            }
            debouncedQ = query.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        .task(id: loadKey) {
            await reload()
        }
        .task(id: "fields|\(companyId)") {
            // `mutations`, not `contactsApi`: the definitions live on the
            // contacts repository beside the writes that use them, and this
            // view already holds it.
            if let response = try? await mutations.contactFields(
                companyId: companyId
            ) {
                fieldDefs = response.data
            }
        }
        // #695: the workspace's tags, for the filter chips. Re-read after a
        // merge or an edit so a tag created on a customer's page shows up.
        .task(id: "tags|\(companyId)|\(refreshKey)") {
            if let page = try? await mutations.tags(companyId: companyId) {
                workspaceTags = page.data
            }
            if let blocked = try? await MessagingRepository(api: graph.api).blockedSenders(companyId: companyId) {
                blockedPhones = Set(blocked.map(\.phone_e164))
            }
        }
        .task(id: companyId) {
            if me == nil {
                resolvedMe = try? await graph.meApi.me()
            }
        }
        // #459: read the phone's own book once, and again the moment access is
        // granted. Never at launch — see DeviceContacts.swift for why the ask
        // waits until the section that needs it is on screen.
        .task(id: deviceAuthorized) {
            deviceRows = deviceAuthorized ? await DeviceContactsAccess.load() : []
        }
        .task(id: notice) {
            // The notice line is a transient snackbar equivalent — it clears
            // itself; a new notice restarts the clock.
            guard notice != nil else { return }
            // #295: an undoable notice stays up longer (UNDO-AUDIT §3).
            try? await Task.sleep(for: .seconds(Toast.seconds(undoable: notice == noticeUndo?.notice)))
            if Task.isCancelled { return }
            notice = nil
        }
        .confirmDialog(
            t("contactsTasks.optOutTitle"),
            item: $listConfirmOptOut,
            message: { contact in
                t("contactsTasks.optOutBody", ["number": formatPhone(contact.phone_e164)])
            },
            confirmLabel: t("contactsTasks.optOut")
        ) { contact in
            Haptics.reject()
            Task {
                do {
                    _ = try await mutations.optOut(companyId: companyId, contactId: contact.id)
                    refreshKey += 1
                } catch {
                    notice = error.userMessage
                }
            }
        }
        .confirmDialog(
            t("contactsTasks.deleteContactTitle"),
            item: $listConfirmDelete,
            message: { _ in t("contactsTasks.deleteContactBody") },
            confirmLabel: t("common.delete"),
            cancelLabel: t("contactsTasks.keepContact")
        ) { contact in
            Haptics.reject()
            Task {
                do {
                    try await mutations.delete(companyId: companyId, contactId: contact.id)
                    selection = nil
                    refreshKey += 1
                    onContactDeleted?(contact.id)
                } catch {
                    notice = error.userMessage
                }
            }
        }
        .sheet(isPresented: $createOpen) {
            CreateContactSheet(mutations: mutations, companyId: companyId) { saved in
                createOpen = false
                showSaved(saved)
            }
        }
        .sheet(item: $addFromDevice) { row in
            // #459: pulling a device contact into the crew's shared book,
            // carrying the name the phone already had.
            CreateContactSheet(
                mutations: mutations,
                companyId: companyId,
                prefillPhone: row.number,
                prefillName: row.name
            ) { saved in
                addFromDevice = nil
                showSaved(saved)
            }
        }
        .sheet(item: $importCandidate) { candidate in
            // #248: raised between picking the file and uploading it, so the
            // attestation is made about a file whose name is on screen — and so
            // an oversized file is refused before anybody is asked to swear to
            // anything. Dismissing without confirming uploads nothing.
            ContactImportConsentSheet(candidate: candidate) { confirmed in
                importCandidate = nil
                runImport(confirmed)
            }
        }
        .sheet(item: $importReport) { report in
            ImportReportSheet(report: report)
        }
        .sheet(item: $importRefusal) { refusal in
            ImportRefusedSheet(refusal: refusal)
        }
        .sheet(item: $exportedCsv) { export in
            ShareSheet(item: export.url) { completed in
                if completed {
                    notice = t("contactsTasks.contactsExported")
                }
                exportedCsv = nil
            }
            .presentationDetents([.medium, .large])
            .ignoresSafeArea()
        }
        .sheet(isPresented: $importPresented, onDismiss: stagePickedFile) {
            ContactImportStartSheet { url in
                pickedFile = url
                importPresented = false
            }
        }
    }

    private var filterSheet: some View {
        ContactFilterSheet(
            sort: sort,
            onSortChange: { sort = $0 },
            defs: fieldDefs,
            tags: workspaceTags,
            active: fieldFilter,
            onChange: { fieldFilter = $0 },
            activeTag: tagFilter,
            onTagChange: { tagFilter = $0 }
        )
    }

    /// Opens the contact above the shell. A number that was already here got what was typed.
    private func showSaved(_ contact: Contact) {
        refreshKey += 1
        AppRouter.shared.openContactId = contact.id
        if contact.wasAlreadyHere {
            AppRouter.shared.say(t("contactsTasks.contactUpdated", ["name": contact.displayName]))
        }
    }

    private var headerBar: some View {
        ContactsHeaderBar(
            isPicking: isSelecting,
            onSelect: menuAction(canPick && !rows.isEmpty) { selection = [] },
            // With nobody on the list, the page has this button itself.
            onImport: menuAction(canImport && !hasNobody) { importPresented = true },
            onExport: menuAction(canExport && !hasNobody) { exportCsv() },
            onBlockedNumbers: menuAction(MemberRole.has(listRole, Capability.conversationsNote)) {
                AppRouter.shared.openSettingsSection = .blockedNumbers
            },
            isWorking: importing || exporting
        )
    }

    private func menuAction(
        _ isOffered: Bool,
        _ run: @escaping @MainActor () -> Void
    ) -> (@MainActor () -> Void)? {
        isOffered ? run : nil
    }

    /// Nobody at all, as against nobody who matches a search or a filter.
    private var hasNobody: Bool {
        guard case .ready = state else { return false }
        return rows.isEmpty && query.isEmpty && debouncedQ.isEmpty && contactFilterCount == 0
    }

    private var contactFilterCount: Int {
        (fieldFilter == nil ? 0 : 1) + (tagFilter == nil ? 0 : 1)
    }

    private var isFiltered: Bool { contactFilterCount > 0 }

    private var contactFilterChips: [ActiveFilterChip] {
        var chips: [ActiveFilterChip] = []
        if let order = contactSortChip(sort, locale: appLocale, onRemove: { sort = ContactsApi.defaultSort }) {
            chips.append(order)
        }
        if let id = tagFilter {
            let name = workspaceTags.first(where: { $0.id == id })?.name ?? ""
            chips.append(ActiveFilterChip(
                id: "tag",
                label: name.isBlank ? t("settingsMore.tagsTitle") : name
            ) { tagFilter = nil })
        }
        if let field = fieldFilter {
            chips.append(ActiveFilterChip(
                id: "field",
                label: contactFieldFilterChipLabel(fieldDefs, field)
            ) { fieldFilter = nil })
        }
        return chips
    }

    private var workingLine: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(t(importing ? "contactsTasks.importing" : "contactsTasks.exporting"))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18)
        .padding(.top, 2)
    }

    /// What an empty list says, which depends on WHY it is empty.
    ///
    /// #291: under an active filter those customers are excluded, not missing.
    /// "They're added automatically when someone texts you" reads as having
    /// none at all, which is alarming and wrong.
    private var emptyMessage: String {
        if !debouncedQ.isEmpty {
            return t("contactsTasks.noMatchesFor", ["query": debouncedQ])
        }
        if isFiltered {
            return t(contactFilterEmptyTitle)
        }
        return t("contactsTasks.contactsEmpty")
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            ListSkeleton(rows: 7, avatar: true, lines: 2)
        case .failed(let message):
            LoadError(message: message) { refreshKey += 1 }
        case .ready:
            if rows.isEmpty {
                // #459: still a ScrollView, because the phone's own contacts
                // render below — and an empty shared book is exactly when
                // somebody needs them most.
                ScrollView {
                    EmptyState(
                        title: emptyMessage,
                        actionTitle: hasNobody && canImport ? t("contactsTasks.importContacts") : nil
                    ) { importPresented = true }

                    devicePhoneSection
                }
                .refreshable { await reload() }
            } else {
                ScrollView {
                    if canImport {
                        DuplicateContactsRow(
                            mutations: mutations,
                            companyId: companyId,
                            contacts: rows,
                            isPicking: isSelecting,
                            isNarrowed: isFiltered || !debouncedQ.isEmpty,
                            onMerged: offerUnmerge
                        )
                    }

                    PaperCard {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(rows.enumerated()), id: \.element.id) { index, contact in
                                if index > 0 {
                                    RowDivider()
                                }
                                listRow(contact)
                            }
                            if nextCursor != nil {
                                RowDivider()
                                Button(
                                    loadingMore
                                        ? t("contactsTasks.loading")
                                        : t("contactsTasks.loadMore")
                                ) {
                                    loadMore()
                                }
                                .buttonStyle(.secondary)
                                .controlSize(.small)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .disabled(loadingMore)
                            }
                        }
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 6)
                    .padding(.bottom, 12)

                    devicePhoneSection
                }
                // Pull to refresh, matching Android. Awaiting the real reload
                // settles the spinner when the data lands, not when the gesture
                // ends.
                .refreshable { await reload() }
            }
        }
    }

    /// #459 — the phone's own address book, its own group below the crew's.
    ///
    /// Never merged into the list above: four hundred personal numbers over
    /// forty shared ones would bury the thing the product is for. Two groups,
    /// each with its own heading, and a wide gap between them.
    @ViewBuilder
    private var devicePhoneSection: some View {
        // #547: every match, not the first fifty. The preview cap below is this
        // layout's decision and applies only while the group is collapsed.
        let matches = filterDeviceContacts(deviceRows, query: debouncedQ)
        let visible = (deviceExpanded || !debouncedQ.isEmpty)
            ? matches
            : Array(matches.prefix(devicePreviewRows))

        VStack(alignment: .leading, spacing: 0) {
            if isFiltered {
                // They carry no tags or answers, so a filter has nothing to find here.
                EmptyView()
            } else if !deviceAuthorized {
                PhoneContactsAsk { deviceAuthorized = await DeviceContactsAccess.request() }
                    .disabled(isSelecting)
            } else if !visible.isEmpty {
                SectionHeader(label: t("contactsTasks.onThisPhone"))
                PaperCard {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(visible.enumerated()), id: \.element.id) { index, row in
                            if index > 0 { RowDivider() }
                            deviceRow(row)
                        }
                    }
                }
                if visible.count < matches.count {
                    Button(t("contactsTasks.showAllFromPhone")) { deviceExpanded = true }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 10)
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 10)
        .padding(.bottom, 28 + MainAction.size)
    }

    /// One row of the phone's own address book.
    ///
    /// Tapping it TEXTS them, because that is what this product does and
    /// because a device contact has no detail screen here to open — it is not
    /// ours. The trailing action pulls them into the crew's shared book with
    /// the name the phone already had.
    @ViewBuilder
    private func deviceRow(_ row: DeviceContactListRow) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                CopyablePhoneNumber(number: row.number)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted500)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture {
                // Only the crew's own contacts can be picked.
                if !isSelecting { AppRouter.shared.composeTo = row.number }
            }

            Button {
                addFromDevice = row
            } label: {
                Image(systemName: "person.badge.plus")
                    .font(.scaled(IconSize.standard, weight: .regular))
                    .foregroundStyle(BrandColor.muted500)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("contactsTasks.addToContacts", ["name": row.name]))
            .stepsAside(isPicking: isSelecting)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
    }

    private func reload() async {
        let requested = loadKey
        let query = debouncedQ.isEmpty ? nil : debouncedQ
        let field = fieldFilter
        let tagId = tagFilter
        let requestedSort = sort
        let unfiltered = query == nil && field == nil && tagId == nil
        nextCursor = nil
        if rows.isEmpty {
            state = .loading
            if unfiltered, requestedSort == ContactsApi.defaultSort,
               let cached: Page<Contact> = await graph.api.cachedGet(
                   "/v1/contacts", query: ["limit": "50", "sort": requestedSort], companyId: companyId
               ), !Task.isCancelled, requested == loadKey {
                rows = cached.data
                state = .ready(())
            }
        }
        guard !Task.isCancelled, requested == loadKey else { return }
        do {
            let page = try await graph.contactsApi.contacts(
                companyId: companyId,
                q: query,
                limit: 50,
                field: field?.key,
                value: field?.value,
                tagId: tagId,
                sort: requestedSort
            )
            guard !Task.isCancelled, requested == loadKey else { return }
            rows = page.data
            nextCursor = page.next_cursor
            state = .ready(())
        } catch is CancellationError {
            return
        } catch {
            guard !Task.isCancelled, requested == loadKey else { return }
            // A FAILED search must never fall through to the rows already on
            // screen: that renders every contact in the workspace as though it
            // matched the query, with only a toast that clears itself to say
            // otherwise. Holding the previous rows while a search is merely in
            // flight is still right — that is the typing behaviour.
            // #291: a FILTERED list never keeps the rows already on screen
            // either — under a new filter those rows are precisely what was
            // excluded, which is the same failure as a fallen-through search.
            if rows.isEmpty || !unfiltered || (error as? ApiError)?.invalidatesOfflineReads == true {
                rows = []
                nextCursor = nil
                state = .failed(error.userMessage)
            } else {
                notice = error.userMessage
            }
        }
    }

    /// Only what is on screen: a contact that a new search or filter hid is not changed.
    private var picked: [Contact] { rows.filter { selection?.contains($0.id) == true } }
    private var isSelecting: Bool { selection != nil }
    /// Whether there is anything they may do with the ones they pick.
    private var canPick: Bool {
        MemberRole.has(listRole, Capability.conversationsNote) || RecordDeletion.canDelete(role: listRole) || canExport
    }

    private func listRow(_ contact: Contact) -> some View {
        let isPicked = selection?.contains(contact.id) == true
        return ContactRow(
            contact: contact, isPicked: isSelecting ? isPicked : nil,
            isBlocked: blockedPhones.contains(contact.phone_e164)
        )
            .background(isPicked ? PickedMark.rowTint : Color.clear)
            .contentShape(Rectangle())
            .onTapGesture {
                if isSelecting {
                    togglePicked(contact)
                } else {
                    AppRouter.shared.openContactId = contact.id
                }
            }
            .onLongPressGesture { togglePicked(contact) }
            .accessibilityAddTraits(isPicked ? [.isButton, .isSelected] : .isButton)
            .accessibilityActions {
                if canPick { Button(t("contactsTasks.selectContact")) { togglePicked(contact) } }
            }
    }

    private func togglePicked(_ contact: Contact) {
        guard canPick else { return }
        Haptics.tap()
        var ids = selection ?? []
        if ids.remove(contact.id) == nil { ids.insert(contact.id) }
        selection = ids
    }

    private var selectionBar: some View {
        ContactSelectionBar(
            mutations: mutations,
            deletion: RecordDeletionRepository(api: graph.api),
            companyId: companyId,
            picked: picked,
            shownCount: rows.count,
            tags: workspaceTags,
            role: listRole,
            isExporting: exporting,
            actionsForOne: listActions,
            onActionForOne: { performListAction($0, for: $1) },
            onSelectAll: { selection = Set(rows.map(\.id)) },
            onClear: { selection = nil },
            onExport: { exportCsv(ids: picked.map(\.id)) },
            onMerge: { mergingPicked = $0 },
            onChanged: { refreshKey += 1 },
            onNotice: { text, undo in
                notice = text
                noticeUndo = undo.map { NoticeUndo(notice: text, run: $0) }
            }
        )
        .sheet(item: $mergingPicked) { pair in
            MergeContactsSheet(
                mutations: mutations, companyId: companyId, pair: pair, contacts: rows
            ) { result, foldedId in
                mergingPicked = nil
                selection = nil
                offerUnmerge(result, foldedId: foldedId)
            }
        }
    }

    private func offerUnmerge(_ result: ContactMergeResult, foldedId: String) {
        refreshKey += 1
        // A merge can leave the kept contact opted out when it was not before.
        let merged = t(result.opted_out ? "contactsTasks.mergedOptedOut" : "contactsTasks.merged")
        notice = merged
        noticeUndo = NoticeUndo(notice: merged, doneNotice: t("contactsTasks.mergedUndone")) {
            try await mutations.unmerge(companyId: companyId, mergedContactId: foldedId)
        }
    }

    private func takeBack(_ undo: NoticeUndo) {
        noticeUndo = nil
        notice = nil
        Task {
            do {
                try await undo.run()
                notice = undo.doneNotice
            } catch {
                notice = error.userMessage
            }
            refreshKey += 1
        }
    }

    private func loadMore() {
        guard let cursor = nextCursor, !loadingMore else { return }
        let requested = loadKey
        loadingMore = true
        Task {
            defer { loadingMore = false }
            do {
                let page = try await graph.contactsApi.contacts(
                    companyId: companyId,
                    q: debouncedQ.isEmpty ? nil : debouncedQ,
                    cursor: cursor,
                    limit: 50,
                    field: fieldFilter?.key,
                    value: fieldFilter?.value,
                    tagId: tagFilter,
                    sort: sort
                )
                guard requested == loadKey else { return }
                rows += page.data
                nextCursor = page.next_cursor
            } catch {
                if requested == loadKey { notice = error.userMessage }
            }
        }
    }

    /// Fetch the CSV (respecting the live search), stage it as a temp file,
    /// and hand it to the system share sheet so it can be AirDropped,
    /// messaged, mailed, or saved to Files — the honest mobile equivalent of
    /// the web download.
    /// `ids` holds the picked contacts, and is empty for the whole list.
    private func exportCsv(ids: [String] = []) {
        exporting = true
        notice = nil
        Task {
            do {
                let csv = ids.isEmpty
                    ? try await mutations.exportCsv(
                        companyId: companyId,
                        q: debouncedQ.isEmpty ? nil : debouncedQ,
                        tagId: tagFilter,
                        field: fieldFilter
                    )
                    : try await mutations.exportPicked(companyId: companyId, ids: ids)
                exportedCsv = try ExportedCsv(csv, name: "contacts.csv")
            } catch {
                notice = (error as? ApiError)?.message
                    ?? t("contactsTasks.exportFailed")
            }
            exporting = false
        }
    }

    private func stagePickedFile() {
        guard let url = pickedFile else { return }
        pickedFile = nil
        stageImport(url)
    }

    /// Reads the file and checks it against the shared bounds, then asks about it. Nothing
    /// leaves the phone in here. The bytes are read now because the picker's URL is only
    /// readable inside the access granted with it.
    private func stageImport(_ url: URL) {
        notice = nil
        Task {
            let accessing = url.startAccessingSecurityScopedResource()
            defer { if accessing { url.stopAccessingSecurityScopedResource() } }
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? -1
            // The larger of the two: which one this is shows once it is read.
            if size > ContactImport.vcardMaxBytes {
                notice = ContactImportKind.of(fileName: url.lastPathComponent, bytes: Data()).sizeMessage(appLocale)
                return
            }
            guard let bytes = try? Data(contentsOf: url) else {
                notice = t("contactsTasks.fileUnreadable")
                return
            }
            let kind = ContactImportKind.of(fileName: url.lastPathComponent, bytes: bytes)
            if bytes.count > kind.maxBytes {
                notice = kind.sizeMessage(appLocale)
                return
            }
            var candidate = ContactImportCandidate(
                kind: kind,
                fileName: url.lastPathComponent,
                bytes: bytes
            )
            // #248 round 3: read what the file actually carries before anything
            // is uploaded, so the questions are asked beside the attestation
            // they make honest rather than after a refusal — and so the person
            // answering can see the VALUES.
            //
            // The two doors ask different questions because the two formats can
            // only say do-not-text in different places: a CSV in a column, a
            // .vcf in a property.
            switch kind {
            case .csv:
                let review = await ContactColumns.reviewFile(bytes)
                if review.rowCount > kind.maxRecords {
                    notice = kind.rowCapMessage(appLocale)
                    return
                }
                candidate.columns = review.columns
            case .vcard:
                candidate.properties = await VCardProperties.scanFile(bytes)
            }
            importCandidate = candidate
        }
    }

    /// Upload a candidate the reader has attested to.
    ///
    /// Takes the whole candidate rather than a `consentAttested: true` of its
    /// own — the attestation is set in one place, the consent sheet's confirm,
    /// and nothing between there and the wire re-states it.
    private func runImport(_ candidate: ContactImportCandidate) {
        importing = true
        notice = nil
        Task {
            defer { importing = false }
            do {
                let result: ImportResult
                switch candidate.kind {
                case .csv:
                    result = try await mutations.importCsv(
                        companyId: companyId,
                        fileName: candidate.fileName,
                        bytes: candidate.bytes,
                        consentAttested: candidate.consentAttested,
                        columns: candidate.declaredColumns,
                        replaceDetails: candidate.replaceDetails
                    )
                case .vcard:
                    result = try await mutations.importVcard(
                        companyId: companyId,
                        fileName: candidate.fileName,
                        bytes: candidate.bytes,
                        consentAttested: candidate.consentAttested,
                        properties: candidate.declaredProperties,
                        replaceDetails: candidate.replaceDetails
                    )
                }
                let names = await Task.detached { ImportNames.of(candidate, result) }.value
                importReport = ImportReport(kind: candidate.kind, result: result, names: names)
                refreshKey += 1
            } catch {
                // #248: an import the server REFUSED is a terminal answer
                // about a file somebody just chose, and it can be a paragraph —
                // the columns nobody accounted for, named one by one. The notice
                // line is a five-second snackbar under the search box, which is
                // where that paragraph went to die: read by nobody, gone before
                // it could be acted on, and the refusal silent all over again.
                //
                // Only the two codes that mean "the server considered THIS FILE
                // and said no". A dropped connection or a 500 is not a fact
                // about the file, and putting it on paper would train people to
                // dismiss the sheet that matters.
                let code = (error as? ApiError)?.code
                if code == ApiErrorCode.validationFailed || code == ApiErrorCode.rateLimited {
                    importRefusal = ImportRefusal(message: error.userMessage)
                } else {
                    notice = error.userMessage
                }
            }
        }
    }
}

/// Spec 27/07 contact identity mark: a soft-square initials tile on the
/// avatar tint (circles stay reserved for members/people elsewhere).
struct ContactSquareAvatar: View {
    let name: String?
    var size: CGFloat = 40
    var cornerRadius: CGFloat = 14
    var fontSize: CGFloat = 12.5
    var tint: Color = BrandColor.avatarTint

    var body: some View {
        // Kept as a named tile so both call sites read the same, but the badge itself
        // is the shared component now. Taking `fontSize` as a parameter is what hid
        // this copy from the #569 sweep: the frame size and the glyph literal never
        // appeared in the same file, so nothing here looked like the bug.
        InitialsAvatar(
            name: name,
            size: size,
            glyph: fontSize,
            typeface: .golos,
            shape: AnyShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)),
            tint: tint
        )
    }
}

/// Where the phone's own contacts would show. The system asks once: after a no, the only way is
/// its own Settings app.
private struct PhoneContactsAsk: View {
    let request: @MainActor () async -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let canAsk = DeviceContactsAccess.canAsk
        let detail = AppStrings.translate(
            appLocale, canAsk ? "contactsTasks.stayOnPhone" : "contactsTasks.contactsNeedSettings"
        )
        PaperCard {
            ItemRow(
                title: AppStrings.translate(appLocale, "contactsTasks.showPhoneContacts"),
                detail: TimedText(visible: detail, spoken: detail),
                isExternal: !canAsk
            ) {
                if canAsk {
                    Task { await request() }
                } else if let settings = URL(string: UIApplication.openSettingsURLString) {
                    UIApplication.shared.open(settings)
                }
            }
            .padding(.horizontal, 15)
        }
    }
}

private struct ContactRow: View {
    let contact: Contact
    /// Nil outside of picking, when the row opens the contact.
    var isPicked: Bool?
    var isBlocked = false

    /// The rest are counted: "+2".
    private static let tagsShown = 2

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(alignment: .center, spacing: 11) {
            if let isPicked {
                PickedMark(isPicked: isPicked, size: 40)
            } else {
                ContactSquareAvatar(name: contact.displayName)
            }
            VStack(alignment: .leading, spacing: 3) {
                WrappingRows(spacing: 6, lineSpacing: 3) {
                    Text(contact.displayName)
                        .font(.golos(13.5, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
                    signs
                }
                numberAndTime
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 11)
        .padding(.horizontal, 15)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var signs: some View {
        let tags = contact.tags ?? []
        if isBlocked { BlockedBadge() }
        if contact.opted_out { OptedOutBadge() }
        ForEach(tags.prefix(Self.tagsShown)) { tag in
            DsChip(text: tag.name, container: BrandColor.inset, content: BrandColor.muted700)
        }
        if tags.count > Self.tagsShown {
            Text(AppStrings.translate(
                appLocale, "inbox.tagOverflow", ["count": "\(tags.count - Self.tagsShown)"]
            ))
            .font(.golos(10.5))
            .foregroundStyle(BrandColor.muted500)
        }
    }

    private var numberAndTime: some View {
        BesideOrUnder {
            // Without a name, the number is the title already.
            if contact.name?.isBlank == false {
                Text(formatPhone(contact.phone_e164))
                    .monospacedDigit()
                    .lineLimit(1)
                    .phoneNumberCopyOnHold(contact.phone_e164)
            }
            if !textSize.isAccessibilitySize { Spacer(minLength: 0) }
            if let at = contact.last_activity_at {
                Text(relativeTime(at))
                    .exactTime(at)
                    .fixedSize()
            }
        }
        .font(.golos(11.5))
        .foregroundStyle(BrandColor.muted500)
    }
}

/// Create a contact by hand: US/CA phone with NANP formatting (the
/// strict shared-module port validates before the server's authoritative
/// pass), plus optional name/address/notes. POST /v1/contacts upserts on the
/// phone, so re-adding an existing number just lands on the same row.
@MainActor
struct CreateContactSheet: View {
    let mutations: ContactMutations
    let companyId: String
    /// Prefill the phone field (the dialer's "Add contact" for a typed,
    /// unknown number, #186 item 5). Empty = a blank sheet.
    var prefillPhone: String = ""
    /// #459: the name the phone already had for this person. Filling it is the
    /// whole difference between pulling a device contact into the shared book
    /// and retyping it.
    var prefillName: String = ""
    let onCreated: @MainActor (Contact) -> Void

    @State private var phone: String
    @State private var name: String
    @State private var address = ""
    @State private var notes = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var phoneFocused: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    init(
        mutations: ContactMutations,
        companyId: String,
        prefillPhone: String = "",
        prefillName: String = "",
        onCreated: @escaping @MainActor (Contact) -> Void
    ) {
        self.mutations = mutations
        self.companyId = companyId
        self.prefillPhone = prefillPhone
        self.prefillName = prefillName
        _name = State(initialValue: prefillName)
        self.onCreated = onCreated
        _phone = State(initialValue: Nanp.formatAsYouType(prefillPhone))
    }

    private var normalized: String? { Nanp.normalize(phone) }

    private var isTyped: Bool {
        phone != Nanp.formatAsYouType(prefillPhone) || name != prefillName || !address.isEmpty || !notes.isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("(416) 555-0123", text: $phone)
                        .keyboardType(.phonePad)
                        .focused($phoneFocused)
                        .onChange(of: phoneFocused) { _, focused in
                            if !focused, let normalized { phone = Nanp.formatAsYouType(normalized) }
                        }
                        .onChange(of: phone) { _, _ in
                            error = nil
                        }
                    if !phone.isEmpty && normalized == nil {
                        Text(t("contactsTasks.nanpHint"))
                            .font(.golos(12))
                            // Not a mistake while it is still being typed.
                            .foregroundStyle(phoneFocused ? BrandColor.muted600 : BrandColor.destructive)
                    }
                } header: {
                    FormHeading(t("contactsTasks.phoneField"))
                }
                Section {
                    TextField(t("contactsTasks.optional"), text: $name)
                        .onChange(of: name) { _, next in
                            if next.count > contactNameMax {
                                name = String(next.prefix(contactNameMax))
                            }
                        }
                } header: {
                    FormHeading(t("contactsTasks.nameField"))
                }
                Section {
                    TextField(t("contactsTasks.optional"), text: $address)
                        .onChange(of: address) { _, next in
                            if next.count > contactAddressMax {
                                address = String(next.prefix(contactAddressMax))
                            }
                        }
                } header: {
                    FormHeading(t("contactsTasks.address"))
                }
                Section {
                    TextField(t("contactsTasks.optional"), text: $notes, axis: .vertical)
                        .lineLimit(2 ... 4)
                        .onChange(of: notes) { _, next in
                            if next.count > contactNotesMax {
                                notes = String(next.prefix(contactNotesMax))
                            }
                        }
                } header: {
                    FormHeading(t("contactsTasks.notesField"))
                }
                if let error {
                    Text(error)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.destructive)
                }
            }
            .scrollContentBackground(.hidden)
            .background(BrandColor.canvas.ignoresSafeArea())
            .navigationTitle(t("contactsTasks.newContact"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(
                        saving
                            ? t("contactsTasks.adding")
                            : t("contactsTasks.addContact")
                    ) { create() }
                        .disabled(normalized == nil || saving)
                }
            }
        }
        .tint(BrandColor.olive)
        .presentationDetents([.large])
        .interactiveDismissDisabled(saving || isTyped)
    }

    private func create() {
        guard let phoneE164 = normalized else { return }
        saving = true
        error = nil
        Task {
            do {
                let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
                let trimmedAddress = address.trimmingCharacters(in: .whitespacesAndNewlines)
                let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
                let created = try await mutations.create(
                    companyId: companyId,
                    phoneE164: phoneE164,
                    name: trimmedName.isEmpty ? nil : trimmedName,
                    address: trimmedAddress.isEmpty ? nil : trimmedAddress,
                    notes: trimmedNotes.isEmpty ? nil : trimmedNotes
                )
                onCreated(created)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// What the file did, in one line, then only what somebody has to look at. It opens once, so what
/// the server reported about a person is either here or nowhere.
@MainActor
struct ImportReportSheet: View {
    let report: ImportReport

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    // On the page, because a bar would cut the largest numbers short.
                    Text(report.result.resultLine(appLocale))
                        .font(.display(24))
                        .foregroundStyle(BrandColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    parts
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.bottom, 24)
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetMainAction {
                    Button(t("contactsTasks.done")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @ViewBuilder
    private var parts: some View {
        let result = report.result
        let stays = ImportStaysOptedOut(result)
        // First: a row that was left out can be fixed in the file, and this can't.
        if !stays.isEmpty {
            part(stays.title(appLocale), note: t("contactsTasks.importAskedToStop")) {
                ImportRowList(
                    rows: stays.rows, report: report, hasReason: false,
                    unlistedLine: stays.unlistedLine(appLocale)
                )
            }
        }
        if !result.errors.isEmpty {
            part(t("contactsTasks.importLeftOut")) {
                ImportRowList(rows: result.errors, report: report)
            }
        }
        if !result.detail_warnings.isEmpty {
            part(t("contactsTasks.importDetailWarnings")) {
                ImportRowList(rows: result.detail_warnings, report: report)
            }
        }
    }

    private func part(
        _ title: String, note: String? = nil, @ViewBuilder rows: () -> some View
    ) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.golos(15, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if let note {
                Text(note)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                    .fixedSize(horizontal: false, vertical: true)
            }
            rows()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Who, with the reason under it, folded after five. Somebody without a name is their number, or
/// "Row 12".
private struct ImportRowList: View {
    let rows: [ImportResult.ImportRowError]
    let report: ImportReport
    var hasReason = true
    /// Said when the server counted more than it named.
    var unlistedLine: String?

    private static let shownAtFirst = 5

    @State private var isShowingAll = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let shown = isShowingAll ? rows : Array(rows.prefix(Self.shownAtFirst))
        ForEach(shown.indices, id: \.self) { index in
            line(shown[index])
        }
        if rows.count > shown.count {
            Button(AppStrings.translate(
                appLocale, "contactsTasks.showMorePairs",
                ["count": groupDigits(rows.count - shown.count, locale: appLocale)]
            )) { isShowingAll = true }
                .buttonStyle(.secondary)
                .controlSize(.small)
        } else if let unlistedLine {
            Text(unlistedLine)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
        }
    }

    private func line(_ row: ImportResult.ImportRowError) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(who(row))
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            if hasReason {
                Text(ImportNames.reasonLine(row.reason, locale: appLocale))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    private func who(_ row: ImportResult.ImportRowError) -> String {
        report.names[row.row]
            ?? ImportNames.number(in: row.reason).map { formatPhone($0) }
            ?? report.kind.rowName(row.row, locale: appLocale)
    }
}

/// An import the server refused, in the server's own words, until somebody closes it (#248).
@MainActor
private struct ImportRefusedSheet: View {
    let refusal: ImportRefusal

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingSheet(title: AppStrings.translate(appLocale, "contactsTasks.nothingWasImported")) {
            Text(refusal.message)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// The title, and one menu with everything but the list's main action. A view of its own so
/// the accessibility audit draws the same header the screen does. An action is nil for
/// somebody who doesn't have it.
private struct ContactsHeaderBar: View {
    let isPicking: Bool
    let onSelect: (@MainActor () -> Void)?
    let onImport: (@MainActor () -> Void)?
    let onExport: (@MainActor () -> Void)?
    let onBlockedNumbers: (@MainActor () -> Void)?
    var isWorking = false

    @Environment(\.appLocale) private var appLocale

    private var hasMenu: Bool {
        onSelect != nil || onImport != nil || onExport != nil || onBlockedNumbers != nil
    }

    var body: some View {
        HStack(spacing: 8) {
            ScreenTitle(text: t("contactsTasks.contactsTitle"))
            Spacer(minLength: 0)
            if hasMenu {
                Menu {
                    item("contactsTasks.selectContact", onSelect)
                    item("contactsTasks.importContacts", onImport)
                        .disabled(isWorking)
                    item("contactsTasks.exportAction", onExport)
                        .disabled(isWorking)
                    item("settingsMore.sectionBlockedNumbers", onBlockedNumbers)
                } label: {
                    PaperIconButton.icon(systemImage: "ellipsis", foreground: BrandColor.ink)
                        .contentShape(Circle())
                }
                .accessibilityLabel(t("recordMenu.moreActions"))
                .stepsAside(isPicking: isPicking)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
    }

    @ViewBuilder
    private func item(_ label: String, _ run: (@MainActor () -> Void)?) -> some View {
        if let run {
            Button(t(label), action: run)
        }
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}

/// Search, and beside it the shared Filter button, which also holds the order of the list.
private struct ContactsSearchRow: View {
    @Binding var query: String
    let filterCount: Int
    let onFilter: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 6) {
            SearchField(
                query: $query,
                placeholder: AppStrings.translate(appLocale, "contactsTasks.searchNameOrNumber"),
                maxLength: 200,
                clearLabel: AppStrings.translate(appLocale, "contactsTasks.clearSearch")
            )
            ListFilterButton(count: filterCount, onTap: onFilter)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 8)
    }
}

// MARK: - Previews

#if DEBUG
/// The Contacts tab as a person sees it, on fixture rows, for the #238 accessibility
/// audit and the #733 screenshots: the real header, search row and rows, and the New
/// contact button. No network, no controller.
@MainActor
func contactsListFixture(
    picked: Set<String>? = nil, tag: String? = nil, sort: String = ContactsApi.defaultSort
) -> some View {
    ContactsAuditScreen(picked: picked, tag: tag, sort: sort)
}

/// Fourteen people: three with tags, one opted out, one without a name, one here twice.
func contactsForPicturesFixture() -> [Contact] {
    let tag = { (name: String) in ContactTag(id: name, name: name) }
    let people: [(name: String?, last: String, tags: [String], days: Double?)] = [
        ("Aaron Whitfield", "0101", ["Repeat customer"], 0.1),
        ("Bartholomew Featherstonehaugh", "0102", [], 0.9),
        ("Carmen Ortiz", "0103", ["Quote sent", "Referral", "Condo"], 1.2),
        ("Dana Reyes", "0104", [], 2),
        ("Dana Reyes", "0105", [], 9),
        ("Elliot Park", "0106", [], 12),
        ("Farah Nasser", "0107", [], 15),
        ("Grace Lindqvist", "0108", [], 21),
        ("Hugo Marchand", "0109", [], nil),
        ("Ines Caldwell", "0110", ["VIP"], 33),
        ("Marcus Bell", "0111", [], 0.5),
        ("Priya Nair", "0112", [], 4),
        ("Theo Lambert", "0113", [], 90),
        (nil, "0114", [], 120),
    ]
    let format = ISO8601DateFormatter()
    return people.map { person in
        var contact = previewContact(
            id: person.last,
            phone: "+1415555" + person.last,
            name: person.name,
            optedOut: person.name == "Hugo Marchand",
            lastActivityAt: person.days.map {
                format.string(from: Date(timeIntervalSinceNow: -86_400 * $0))
            }
        )
        contact.tags = person.tags.map(tag)
        return contact
    }
}

@MainActor
private struct ContactsAuditScreen: View {
    let picked: Set<String>?
    /// The tag the list is narrowed to.
    let tag: String?
    let sort: String

    @Environment(\.appLocale) private var appLocale

    private var contacts: [Contact] {
        let shown = contactsForPicturesFixture().filter { contact in
            tag == nil || contact.tags?.contains { $0.name == tag } == true
        }
        guard sort == "recent" else { return shown }
        return shown.sorted { ($0.last_activity_at ?? "") > ($1.last_activity_at ?? "") }
    }

    private var chips: [ActiveFilterChip] {
        [
            contactSortChip(sort, locale: appLocale) {},
            tag.map { ActiveFilterChip(id: "tag", label: $0) {} },
        ].compactMap { $0 }
    }

    var body: some View {
        let contacts = contacts
        VStack(spacing: 0) {
            ContactsHeaderBar(
                isPicking: picked != nil, onSelect: {}, onImport: {}, onExport: {}, onBlockedNumbers: {}
            )
            ContactsSearchRow(query: .constant(""), filterCount: tag == nil ? 0 : 1, onFilter: {})
            ActiveFilterChips(chips: chips, onClearAll: {})
            ScrollView {
                if tag == nil { duplicates }
                PaperCard {
                    VStack(spacing: 0) {
                        ForEach(contacts, id: \.id) { contact in
                            if contact.id != contacts.first?.id { RowDivider() }
                            row(contact)
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 6)
                VStack {
                    if tag == nil { PhoneContactsAsk {} }
                }
                .padding(.horizontal, 18)
                .padding(.top, 22)
                .padding(.bottom, 28 + MainAction.size)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(BrandColor.canvas)
        .mainAction(
            systemImage: "person.badge.plus",
            label: AppStrings.translate(appLocale, "contactsTasks.newContact"),
            isVisible: picked == nil
        ) {}
    }

    private var duplicates: some View {
        DuplicatePairRows(
            pairs: [
                DuplicatePair(
                    contact_a: "0104", name_a: "Dana Reyes", phone_a: "+14155550104",
                    contact_b: "0105", name_b: "Dana Reyes", phone_b: "+14155550105",
                    reason: ""
                )
            ],
            onOpen: { _ in }
        )
        .stepsAside(isPicking: picked != nil)
    }

    private func row(_ contact: Contact) -> some View {
        let isPicked = picked?.contains(contact.id) == true
        return ContactRow(
            contact: contact, isPicked: picked == nil ? nil : isPicked, isBlocked: contact.id == "0108"
        )
            .background(isPicked ? PickedMark.rowTint : Color.clear)
    }
}
#endif

private func previewContact(
    id: String,
    phone: String,
    name: String?,
    optedOut: Bool = false,
    lastActivityAt: String? = nil
) -> Contact {
    Contact(
        id: id,
        phone_e164: phone,
        name: name,
        address: nil,
        notes: nil,
        consent_source: nil,
        consent_at: nil,
        consent_attested_by: nil,
        // #393: nil means a first text here would still carry the signature.
        first_identification_sent_at: nil,
        deleted_at: nil,
        created_at: "2026-07-08T14:00:00Z",
        updated_at: "2026-07-10T09:00:00Z",
        opted_out: optedOut,
        last_activity_at: lastActivityAt
    )
}

#Preview("Contacts tab") {
    ContactsTab(graph: AppGraph(), companyId: "preview-co")
}

#Preview("New contact sheet") {
    let graph = AppGraph()
    CreateContactSheet(
        mutations: ContactMutations(
            api: graph.api,
            multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
        ),
        companyId: "preview-co",
        onCreated: { _ in }
    )
}
