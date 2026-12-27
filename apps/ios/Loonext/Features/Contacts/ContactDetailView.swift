import SwiftUI

/// One customer: who they are, what is written down about them, their tasks, and everything
/// else behind one line each. It is a page to read. Changing something is behind Edit.
struct ContactDetailView: View {
    let graph: AppGraph
    let companyId: String
    let contactId: String
    /// Nil hides the ways to a conversation.
    let onOpenConversation: (@MainActor (_ conversationId: String) -> Void)?
    let onComposeNew: ((_ contactId: String) -> Void)?
    var onMergedContact: ((String) -> Void)? = nil
    /// The name a call from here goes out with.
    var callerIdName: String = ""
    var canUnmerge: Bool = false
    var canDelete: Bool = false
    /// Changing them, tasks for them and blocking them all need `conversations.note`.
    var canWrite: Bool = true
    var role: String?
    /// What the link that opened the page asks for.
    var place: ContactPlace?
    var onContactDeleted: ((String) -> Void)? = nil
    var onComposeNumber: ((String, String) -> Void)? = nil

    private enum DetailState {
        case loading
        case failed(message: String, notFound: Bool)
        case ready(Contact)
        case erasure(CustomerErasure)
    }

    @State private var state: DetailState = .loading
    @State private var loads = 0
    @State private var actionError: String?
    @State private var working = false
    @State private var placingCall = false

    @State private var members: [Member] = []
    /// The questions this workspace asks. None when they can't be read, and the page still opens.
    @State private var fields: [ContactFieldDef] = []
    @State private var workspaceTags: [Tag] = []
    @State private var companyLocale: String?
    /// What a new quote is written in.
    @State private var currency = BillingCurrency.usd
    /// Newest first. Nil until they are read.
    @State private var conversations: [ConversationListItem]?
    @State private var blockedSender: BlockedSender?
    @State private var blockedSenderRevision = 0

    @State private var editing: ContactEditing?
    @State private var openFolds: Set<ContactPlace> = []
    /// Where the page still has to scroll to.
    @State private var goal: ContactPlace?
    @State private var newTask: NewTaskContext?
    @State private var tasksMade = 0
    @State private var isQuoting = false
    /// The conversation a quote went into, opened once its sheet has closed.
    @State private var quotedConversationId: String?
    @State private var isExportingHistory = false
    @State private var isErasing = false
    @State private var confirmBlock = false
    @State private var confirmOptOut = false
    @State private var confirmDelete = false

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var mutations: ContactMutations {
        ContactMutations(
            api: graph.api,
            multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
        )
    }

    private var contact: Contact? {
        if case .ready(let value) = state { return value }
        return nil
    }

    private var erasurePending: Bool {
        if case .erasure(let receipt) = state { return receipt.state == "erasing" }
        return false
    }

    var body: some View {
        withSheets(withDialogs(withData(page)))
    }

    private var page: some View {
        VStack(spacing: 0) {
            switch state {
            case .loading:
                CenteredLoading()
            case .failed(let message, let notFound):
                if notFound {
                    Text(message)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.muted500)
                        .padding(24)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                } else {
                    LoadError(message: message) { reload() }
                }
            case .ready(let contact):
                readyBody(contact)
            case .erasure(let receipt):
                ContactErasureReceipt(receipt: receipt)
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        // Their name is right under the bar.
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        // The list it was opened from hides the bar.
        .toolbar(.visible, for: .navigationBar)
        .toolbar {
            if let contact, !contactMenuActions(contact).visible.isEmpty {
                ToolbarItem(placement: .topBarTrailing) { contactMenu(contact) }
            }
        }
    }

    // MARK: - Reading

    private func withData(_ screen: some View) -> some View {
        screen
            .task(id: contactId) { await load() }
            .task(id: erasurePending) { await followErasure() }
            .task(id: companyId) { await loadWorkspace() }
            .task(id: contact?.phone_e164 ?? "") { await loadConversations() }
            .task(id: contact?.phone_e164 ?? "") { await loadBlockedSender() }
    }

    /// Not a `.task`, so a change made in the Edit form is read back while the form covers this.
    private func reload() {
        Task { await load() }
    }

    private func load() async {
        loads += 1
        let load = loads
        if case .loading = state,
           let cached: Contact = await graph.api.cachedGet("/v1/contacts/\(contactId)", companyId: companyId),
           cached.id == contactId, !Task.isCancelled {
            show(cached)
        }
        guard !Task.isCancelled else { return }
        do {
            let loaded = try await mutations.detail(companyId: companyId, contactId: contactId)
            if loaded.id != contactId, let onMergedContact {
                state = .loading
                onMergedContact(loaded.id)
                return
            }
            // One that was asked for later says more.
            guard load == loads else { return }
            show(loaded)
        } catch is CancellationError {
            return
        } catch let error as ApiError where error.code == ApiErrorCode.notFound {
            if canDelete, let receipt = try? await mutations.erasure(companyId: companyId, contactId: contactId),
               receipt.state != "ready" {
                state = .erasure(receipt)
                return
            }
            state = .failed(message: t("contactsTasks.contactGone"), notFound: true)
        } catch {
            // What is on screen stays when reading it again fails.
            if case .ready = state, (error as? ApiError)?.invalidatesOfflineReads != true { return }
            state = .failed(message: error.userMessage, notFound: false)
        }
    }

    private func show(_ loaded: Contact) {
        var isFirst = true
        if case .ready = state { isFirst = false }
        state = .ready(loaded)
        guard isFirst, let place else { return }
        if place == .timezone {
            if canWrite { editing = ContactEditing(place: place) }
        } else {
            openFolds.insert(place)
            goal = place
        }
    }

    private func followErasure() async {
        while erasurePending, !Task.isCancelled {
            try? await Task.sleep(for: .seconds(10))
            if Task.isCancelled { break }
            guard let result = try? await mutations.erasure(companyId: companyId, contactId: contactId)
            else { continue }
            if result.state == "ready" { await load() } else { state = .erasure(result) }
        }
    }

    private func loadWorkspace() async {
        let mutations = mutations
        let company = companyId
        async let people = try? await mutations.members(companyId: company)
        async let questions = try? await mutations.contactFields(companyId: company)
        async let tags = try? await mutations.tags(companyId: company)
        async let me = try? await graph.meApi.me(companyId: company)
        if let page = await people { members = page.data }
        if let response = await questions { fields = response.data }
        if let page = await tags { workspaceTags = page.data }
        if let workspace = await me?.company {
            companyLocale = workspace.locale
            currency = moneyCurrency(account: nil, country: workspace.country)
            guard canReadPayoutAccount(role: role) else { return }
            let account = try? await PayoutAccountCache.shared.account(companyId: company, using: PaymentsApi(api: graph.api))
            currency = moneyCurrency(account: account, country: workspace.country)
        }
    }

    private func loadConversations() async {
        guard let contact else { return }
        let found = try? await MessagingRepository(api: graph.api)
            .conversationsForPhone(companyId: companyId, phoneE164: contact.phone_e164)
        guard !Task.isCancelled else { return }
        // Without an answer a new text is offered, and it goes to the conversation there is.
        // The search reads the texts too, so somebody else who was sent this number is in the answer.
        let theirs = found?.data.filter { $0.contact_id == contact.id }
        conversations = theirs ?? conversations ?? []
    }

    private func loadBlockedSender() async {
        guard let phone = contact?.phone_e164 else { return }
        let revision = blockedSenderRevision
        let sender = try? await MessagingRepository(api: graph.api)
            .blockedSenders(companyId: companyId)
            .first { $0.phone_e164 == phone }
        guard !Task.isCancelled, revision == blockedSenderRevision else { return }
        blockedSender = sender
    }

    private func memberName(_ userId: String?) -> String? {
        guard let userId else { return nil }
        let name = members.first { $0.user_id == userId }?.display_name
        return (name?.isBlank ?? true) ? nil : name
    }

    private func runAction(_ action: @escaping () async throws -> Void) {
        working = true
        actionError = nil
        Task {
            do {
                try await action()
            } catch {
                actionError = error.userMessage
            }
            working = false
        }
    }

    // MARK: - What opens over it

    private func withDialogs(_ screen: some View) -> some View {
        screen
            .confirmDialog(
                t("thread.blockTitle"),
                isPresented: $confirmBlock,
                message: t("thread.blockBody"),
                confirmLabel: t("thread.blockConfirm")
            ) {
                guard let phone = contact?.phone_e164 else { return }
                runAction {
                    let sender = try await MessagingRepository(api: graph.api)
                        .blockSender(companyId: companyId, phoneE164: phone)
                    applyBlockChange(sender)
                }
            }
            .confirmDialog(
                t("contactsTasks.optOutTitle"),
                isPresented: $confirmOptOut,
                message: t("contactsTasks.optOutBody", ["number": formatPhone(contact?.phone_e164)]),
                confirmLabel: t("contactsTasks.optOut")
            ) {
                runAction {
                    _ = try await mutations.optOut(companyId: companyId, contactId: contactId)
                    reload()
                }
            }
            .confirmDialog(
                t("contactsTasks.deleteContactTitle"),
                isPresented: $confirmDelete,
                message: t("contactsTasks.deleteContactBody"),
                confirmLabel: t("common.delete"),
                cancelLabel: t("contactsTasks.keepContact")
            ) {
                runAction {
                    try await mutations.delete(companyId: companyId, contactId: contactId)
                    onContactDeleted?(contactId)
                    dismiss()
                }
            }
    }

    private func withSheets(_ screen: some View) -> some View {
        screen
            .fullScreenCover(item: $editing) { opened in
                if let contact { editSheet(contact, at: opened.place) }
            }
            .sheet(isPresented: $isErasing) {
                ContactErasureSheet(
                    mutations: mutations, companyId: companyId, contactId: contactId,
                    onErasing: { receipt in
                        state = .erasure(receipt)
                        isErasing = false
                    },
                    onDismiss: { isErasing = false }
                )
            }
            .sheet(isPresented: $isExportingHistory) {
                ExportHistorySheet(
                    mutations: mutations, companyId: companyId, contactId: contactId,
                    isOwner: role == MemberRole.owner, onDismiss: { isExportingHistory = false }
                )
            }
            .newTaskSheet($newTask, graph: graph, companyId: companyId) { _ in tasksMade += 1 }
            .sheet(isPresented: $isQuoting, onDismiss: openQuoted) {
                if let contact {
                    QuoteCustomerSheet(
                        quotes: QuotesApi(api: graph.api),
                        companyId: companyId,
                        contactId: contact.id,
                        customerName: contact.displayName,
                        currency: currency
                    ) { conversation in
                        quotedConversationId = conversation
                        isQuoting = false
                    }
                }
            }
    }

    private func editSheet(_ contact: Contact, at place: ContactPlace?) -> some View {
        ContactEditSheet(
            mutations: mutations,
            companyId: companyId,
            contact: contact,
            fields: fields,
            workspaceTags: workspaceTags,
            companyLocale: companyLocale,
            consent: consent(contact),
            place: place,
            onChanged: reload,
            onNewTag: {
                if let page = try? await mutations.tags(companyId: companyId) { workspaceTags = page.data }
            },
            onDone: { editing = nil }
        )
    }

    private func openQuoted() {
        guard let quotedConversationId else { return }
        self.quotedConversationId = nil
        onOpenConversation?(quotedConversationId)
    }

    // MARK: - What can be done about them

    private func applyBlockChange(_ sender: BlockedSender?) {
        blockedSenderRevision += 1
        blockedSender = sender
    }

    private func contactMenuActions(_ contact: Contact) -> [RecordAction] {
        contactActions(
            ContactActionsInput(
                canOpen: false,
                optedOut: contact.opted_out,
                carrierEnforced: isCarrierEnforcedOptOut(contact.opt_out_source),
                blocked: blockedSender != nil,
                canBlock: canWrite,
                canDelete: canDelete,
                canExport: MemberRole.has(role, Capability.contactsBulk),
                canOptIn: contact.can_opt_in != false
            )
        )
    }

    private func performContactAction(_ actionId: String, _ contact: Contact) {
        switch actionId {
        case ContactActionId.export:
            isExportingHistory = true
        case ContactActionId.block:
            confirmBlock = true
        case ContactActionId.unblock:
            guard let blocked = blockedSender else { return }
            runAction {
                try await MessagingRepository(api: graph.api)
                    .unblockSender(companyId: companyId, id: blocked.id)
                applyBlockChange(nil)
            }
        case ContactActionId.optOut:
            confirmOptOut = true
        case ContactActionId.optIn:
            runAction {
                _ = try await mutations.revokeOptOut(companyId: companyId, contactId: contactId)
                reload()
            }
        case ContactActionId.delete:
            confirmDelete = true
        case ContactActionId.erase:
            isErasing = true
        default:
            break
        }
    }

    // MARK: - Call

    /// Asks for the microphone before a line is reserved.
    private func callWithMicPreflight(_ contact: Contact, number: String? = nil) {
        let manager = CallsManager.get(graph: graph)
        if manager.hasMicPermission {
            placeCall(contact, manager: manager, number: number)
            return
        }
        Task {
            if await manager.requestMicPermission() {
                placeCall(contact, manager: manager, number: number)
            } else {
                actionError = t("contactsTasks.micNeededToPlace")
            }
        }
    }

    /// What the server refuses, it says why, and that is shown as it is.
    private func placeCall(_ contact: Contact, manager: CallsManager, number: String?) {
        guard !placingCall else { return }
        placingCall = true
        actionError = nil
        manager.start(companyId: companyId, callerIdName: callerIdName)
        Task {
            defer { placingCall = false }
            do {
                try await manager.placeCall(
                    displayName: (contact.name?.isBlank ?? true)
                        ? formatPhone(number ?? contact.phone_e164)
                        : (contact.name ?? ""),
                    contactId: contact.id,
                    contactPhoneE164: number
                )
            } catch {
                actionError = error.userMessage
            }
        }
    }

    private func contactMenu(_ contact: Contact) -> some View {
        Menu {
            RecordMenuContent(actions: contactMenuActions(contact)) { actionId, _ in
                performContactAction(actionId, contact)
            }
        } label: {
            Image(systemName: "ellipsis.circle")
        }
        .accessibilityLabel(t("recordMenu.moreActionsFor", ["name": contact.displayName]))
    }

    // MARK: - The page

    fileprivate func readyBody(_ contact: Contact) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    who(contact)
                    ContactDetailsSection(
                        rows: contactDetailRows(contact, fields: fields, locale: appLocale),
                        onEdit: canWrite ? edit : nil,
                        onText: texting(contact),
                        onCall: { callWithMicPreflight(contact, number: $0) }
                    )
                    ContactTasksSection(
                        graph: graph, companyId: companyId, contactId: contact.id, reloadKey: tasksMade,
                        onReady: { arrive(at: .tasks, proxy) }
                    )
                    .id(ContactPlace.tasks)
                    ContactFolds(
                        graph: graph,
                        companyId: companyId,
                        contactId: contact.id,
                        contactName: contact.displayName,
                        conversations: conversations ?? [],
                        open: $openFolds,
                        onOpenConversation: onOpenConversation,
                        onReady: { arrive(at: $0, proxy) }
                    )
                }
                .padding(.horizontal, 18)
                .padding(.top, 4)
                .padding(.bottom, 24)
            }
        }
    }

    private func edit() { editing = ContactEditing(place: nil) }

    /// Nil where this page can't start a text.
    private func texting(_ contact: Contact) -> (@MainActor (String) -> Void)? {
        guard let onComposeNumber else { return nil }
        return { number in onComposeNumber(contact.id, number) }
    }

    /// A list the page was opened at is scrolled to once it is there.
    private func arrive(at place: ContactPlace, _ proxy: ScrollViewProxy) {
        guard goal == place else { return }
        goal = nil
        Task { withAnimation { proxy.scrollTo(place, anchor: .top) } }
    }

    private func who(_ contact: Contact) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            RecordHeader(showsActions: false) {
                EmptyView()
            } content: {
                WrappingRows(spacing: 8, lineSpacing: 4) {
                    Text(contact.displayName)
                        .font(.display(24))
                        .kerning(-0.2)
                        .foregroundStyle(BrandColor.ink)
                        .accessibilityAddTraits(.isHeader)
                    if contact.opted_out {
                        Text(t("contactsTasks.optedOut"))
                            .font(.golos(13, weight: .semibold))
                            .foregroundStyle(BrandColor.destructive)
                    }
                    if blockedSender != nil { BlockedBadge() }
                }
                // Somebody without a name is listed by their number already.
                let isNamed = !(contact.name ?? "").isBlank
                let clock = theirClock(contact, locale: appLocale)
                if isNamed || clock != nil {
                    WrappingRows(spacing: 14, lineSpacing: 4) {
                        if isNamed { CopyablePhoneNumber(number: contact.phone_e164) }
                        if let clock { Text(clock) }
                    }
                    .font(.golos(15))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.muted600)
                }
            } trailing: {
                EmptyView()
            } actions: {
                EmptyView()
            }
            buttons(contact)
            if let actionError {
                Text(actionError)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.destructive)
            }
            if contact.opted_out { optedOutNotice(contact) }
            if let mergedFrom = contact.merged_from {
                MergedFromRow(mergedFrom: mergedFrom, canUnmerge: canUnmerge) {
                    runAction {
                        try await mutations.unmerge(companyId: companyId, mergedContactId: mergedFrom.id)
                        reload()
                    }
                }
            }
        }
    }

    /// Side by side where they fit, and otherwise the main one over the others.
    private func buttons(_ contact: Contact) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                conversationButton(contact)
                callButton(contact)
                newMenu(contact)
            }
            VStack(alignment: .leading, spacing: 8) {
                conversationButton(contact)
                HStack(spacing: 8) {
                    callButton(contact)
                    newMenu(contact)
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                conversationButton(contact)
                callButton(contact)
                newMenu(contact)
            }
        }
    }

    private func conversationButton(_ contact: Contact) -> some View {
        Group {
            if let onOpenConversation, let latest = conversations?.first {
                Button(t("contactsTasks.openConversation")) { onOpenConversation(latest.id) }
            } else if onOpenConversation != nil, conversations == nil, (contact.conversation_count ?? 0) > 0 {
                // There is one, and which it is will be known in a moment.
                Button(t("contactsTasks.openConversation")) {}
                    .disabled(true)
            } else if let onComposeNew, !contact.opted_out {
                Button(t("contactsTasks.messageAria")) { onComposeNew(contact.id) }
            }
        }
        .buttonStyle(.filled)
    }

    @ViewBuilder
    private func callButton(_ contact: Contact) -> some View {
        if !contact.opted_out {
            Button(t(placingCall ? "contactsTasks.calling" : "contactsTasks.call")) {
                callWithMicPreflight(contact)
            }
            .buttonStyle(.secondary)
            .disabled(placingCall)
        }
    }

    /// A task, or a quote for somebody who can be texted.
    @ViewBuilder
    private func newMenu(_ contact: Contact) -> some View {
        if canWrite {
            if onOpenConversation != nil, !contact.opted_out,
               MemberRole.has(role, Capability.conversationsSend) {
                Menu(t("contactsTasks.new")) {
                    Button(t("thread.newTask")) { startTask(contact) }
                    Button(t("quotes.newQuote")) { isQuoting = true }
                }
                .menuStyle(.button)
                .buttonStyle(.secondary)
            } else {
                Button(t("thread.newTask")) { startTask(contact) }
                    .buttonStyle(.secondary)
            }
        }
    }

    private func startTask(_ contact: Contact) {
        Haptics.tap()
        newTask = NewTaskContext(
            conversationId: conversations?.first?.id,
            contactId: contact.id,
            contactName: contact.displayName,
            address: contact.address
        )
    }

    /// How to undo it. Texting STOP blocks them at the carrier, so nothing here can.
    @ViewBuilder
    private func optedOutNotice(_ contact: Contact) -> some View {
        if isCarrierEnforcedOptOut(contact.opt_out_source) {
            undoBox { Text(t("contactsTasks.optedOutByCarrier")) }
        } else if contact.can_opt_in != false {
            undoBox {
                Text(t("contactsTasks.optedOutByHand"))
                Button(t(working ? "contactsTasks.working" : "contactsTasks.markOptedInAgain")) {
                    runAction {
                        _ = try await mutations.revokeOptOut(companyId: companyId, contactId: contactId)
                        reload()
                    }
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(working)
            }
        }
    }

    private func undoBox(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8, content: content)
            .font(.golos(14))
            .foregroundStyle(BrandColor.muted900)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(BrandColor.cream, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private func consent(_ contact: Contact) -> String? {
        guard contact.consent_source != nil else { return nil }
        return consentLine(
            consentSource: contact.consent_source,
            consentAt: contact.consent_at,
            consentAttestedBy: contact.consent_attested_by,
            memberName: memberName,
            locale: appLocale
        )
    }
}

/// The Edit form, and what it opens at.
private struct ContactEditing: Identifiable {
    let place: ContactPlace?
    let id = "edit"
}

private func previewContact() -> Contact {
    Contact(
        id: "ct1",
        phone_e164: "+14165550134",
        name: "Dana Whitcomb",
        address: "82 Birchmount Rd",
        notes: "Gate code 4411. Dog is friendly.",
        consent_source: ConsentSource.inboundSms,
        consent_at: "2026-07-08T14:00:00Z",
        consent_attested_by: nil,
        first_identification_sent_at: nil,
        deleted_at: nil,
        created_at: "2026-07-08T14:00:00Z",
        updated_at: "2026-07-10T09:00:00Z",
        opted_out: false,
        last_activity_at: "2026-07-15T18:00:00Z"
    )
}

#Preview("Contact") {
    NavigationStack {
        ContactDetailView(
            graph: AppGraph(),
            companyId: "preview-co",
            contactId: "ct1",
            onOpenConversation: { _ in },
            onComposeNew: { _ in }
        )
        .readyBody(previewContact())
    }
}
