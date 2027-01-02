import PhotosUI
import SwiftUI

private struct ComposeIntentKey: Equatable {
    let recipient: String
    let body: String
    let photoIds: [String]
    let sendAt: String?
}

/// Outbound-first compose: pick a contact or type a US/CA number (live NANP
/// formatting), see the destination's local time, write the first message, and
/// send with a client Idempotency-Key. A quiet-hours 409 opens a confirm dialog
/// that resends with quiet_hours_confirmed=true under the SAME key — the
/// Android NewConversationScreen's twin.
@MainActor
struct NewConversationView: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let prefillContactId: String?
    /// A dialed number or a saved contact's selected number.
    var prefillPhone: String?
    let onCreated: @MainActor (String) -> Void
    let onBack: @MainActor () -> Void

    @State private var bootstrap: LoadState<[PhoneNumberSummary]> = .loading
    @State private var businessName: String?
    /// #393: the exact signature the server would add, or nil when signing is
    /// off. Never composed here — see Signature.swift.
    @State private var companySignature: String?
    @State private var selectedContact: Contact?
    @State private var bootKey = 0
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            switch bootstrap {
            case .loading:
                CenteredLoading()
            case .failed(let message):
                LoadError(message: message) { bootKey += 1 }
            case .ready(let numbers):
                NewConversationLoaded(
                    repo: MessagingRepository(api: graph.api),
                    outbox: graph.outbox,
                    companyId: companyId,
                    numbers: numbers,
                    businessName: businessName,
                    senderName: me.display_name,
                    companySignature: companySignature,
                    selectedContact: selectedContact,
                    prefillPhone: selectedContact == nil ? prefillPhone : nil,
                    prefillContactNumber: prefillContactId != nil && selectedContact?.id == prefillContactId ? prefillPhone : nil,
                    onContactChange: { selectedContact = $0 },
                    onCreated: onCreated,
                    onKept: kept,
                    onBack: onBack
                )
            }
        }
        .task(id: "\(companyId)|\(bootKey)") {
            bootstrap = .loading
            do {
                let meView = try await readMe()
                businessName = meView.company?.name
                companySignature = meView.company?.first_message_identification_suffix
                let numbers = (meView.company?.numbers ?? [])
                    .filter { $0.status == NumberStatus.active }
                if let prefillContactId, selectedContact == nil {
                    selectedContact = try? await MessagingRepository(api: graph.api)
                        .contact(companyId: companyId, contactId: prefillContactId)
                }
                bootstrap = .ready(numbers)
            } catch {
                bootstrap = .failed(error.userMessage)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
    }

    /// With no signal, what the app opened with is enough to write a text.
    private func readMe() async throws -> Me {
        do {
            return try await graph.meApi.me(companyId: companyId)
        } catch let error as ApiError where error.code == ApiErrorCode.network && me.company != nil {
            return me
        }
    }

    private func kept(isForLater: Bool) {
        AppRouter.shared.notice = ThreadNotice(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(appLocale, isForLater ? "thread.keptLaterText" : "thread.keptText")
        )
        onBack()
    }
}

@MainActor
private struct NewConversationLoaded: View {
    let repo: MessagingRepository
    let outbox: OutboxCoordinator
    let companyId: String
    let numbers: [PhoneNumberSummary]
    let businessName: String?
    /// #274: the signed-in member's name, for {my_name} in the preview. Passed
    /// in because `me` belongs to the outer view, and threading the one field
    /// this needs beats handing a whole session object down.
    let senderName: String?
    /// #393: the company-wide signature, before the per-customer check.
    let companySignature: String?
    let selectedContact: Contact?
    /// #459: the dialer's number, seeded into the recipient field once.
    var prefillPhone: String?
    var prefillContactNumber: String?
    let onContactChange: @MainActor (Contact?) -> Void
    let onCreated: @MainActor (String) -> Void
    /// No signal: the phone keeps it and sends it later.
    let onKept: @MainActor (_ isForLater: Bool) -> Void
    let onBack: @MainActor () -> Void

    @State private var recipientInput = ""
    /// Applied once. Re-seeding on every render would fight the person the
    /// moment they cleared the field to pick somebody else.
    @State private var prefillApplied = false
    @State private var alternateNumber: String?
    @State private var contactMatches: [Contact] = []
    @State private var blockedPhones: Set<String> = []
    @State private var fromNumberId: String?
    @State private var composer: ComposerState?
    @State private var sending = false
    @State private var quietHoursPrompt: ComposeBody?
    @State private var sendLaterOpen = false
    @State private var pickTimeOpen = false
    @State private var quietSchedule: ScheduleQuietHoursConfirmation?
    @State private var templatePickerOpen = false
    /// #475: which saved reply is in the box, and what it said on arrival.
    @State private var templateUse: (id: String, body: String)?
    @State private var photosPickerOpen = false
    @State private var cameraOpen = false
    @State private var fileImporterOpen = false
    @State private var photoSelection: [PhotosPickerItem] = []
    @State private var lastIntent: (key: ComposeIntentKey, idempotencyKey: String)?
    @State private var noticeText: String?
    @State private var noticeDismissTask: Task<Void, Never>?
    @FocusState private var toFocused: Bool
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    /// #228 — this screen's words, in the reader's language.
    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// " · Opted out", assembled rather than written: the separator is
    /// punctuation and the words are the catalogue's.

    private var rawDigits: String { Nanp.nationalDigits(recipientInput) }
    private var rawE164: String? { Nanp.toE164(recipientInput) }
    private var alternate: ContactPhone? {
        selectedContact?.phones?.first { $0.phone_e164 == alternateNumber }
    }
    private var recipientE164: String? {
        (selectedContact == nil ? nil : alternateNumber) ?? selectedContact?.phone_e164 ?? rawE164
    }
    private var localTimeLabel: String? {
        recipientE164.flatMap { Nanp.destinationLocalTimeLabel($0) }
    }
    /// #225: label PLUS whether it is late there. Without the second half this
    /// view styled every hour as the amber late-hour notice, so an ordinary
    /// afternoon read as a warning — Android has had two states all along.
    private var localClock: (label: String, hour: Int, quiet: Bool)? {
        recipientE164.flatMap { Nanp.destinationClock($0) }
    }

    private var validDestination: Bool {
        guard let recipientE164 else { return false }
        return Nanp.isReachableDestination(recipientE164)
    }

    private var recipientHint: String? {
        let raw = recipientInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if let rawE164 {
            if contactMatches.isEmpty { return t("thread.noContactMatch") }
            // Written that way in the field, the line would only say it twice.
            let number = formatPhone(rawE164)
            return raw == number ? nil : t("thread.willText", ["number": number])
        }
        return rawDigits.count >= 10 || raw.hasPrefix("+") ? t("apiRefusals.outboundDestination") : nil
    }

    private var canSend: Bool {
        guard let composer else { return false }
        return !sending &&
            fromNumberId != nil &&
            (selectedContact != nil || rawE164 != nil) &&
            !composer.text.isBlank
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                header
                if numbers.isEmpty {
                    noNumberState
                } else if let composer {
                    form(composer: composer)
                    sendBar
                }
            }
            if let noticeText {
                Text(noticeText)
                    .font(.golos(13))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 80)
                    .onTapGesture { self.noticeText = nil }
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .onAppear {
            if fromNumberId == nil { fromNumberId = numbers.first?.id }
            // #459: the number the dialer had on screen. Seeded into the field
            // rather than committed as a recipient, so the person can still see
            // and correct what they dialed.
            if let prefillPhone, !prefillApplied {
                prefillApplied = true
                recipientInput = formatPhone(prefillPhone)
            }
            if composer == nil {
                composer = ComposerState(
                    draftKey: ComposerDrafts.newConversation,
                    drafts: ComposerDrafts()
                )
            }
        }
        .onChange(of: selectedContact?.id, initial: true) { _, _ in
            alternateNumber = prefillContactNumber
        }
        .task(id: selectedContact?.id) {
            guard let selectedContact, selectedContact.phones == nil,
                  let fullContact = try? await repo.contact(companyId: companyId, contactId: selectedContact.id),
                  !Task.isCancelled else { return }
            onContactChange(fullContact)
        }
        // Contact search over the recipient input (debounced, ≥2 chars).
        .task(id: companyId) {
            guard let blocked = try? await repo.blockedSenders(companyId: companyId) else { return }
            blockedPhones = Set(blocked.map(\.phone_e164))
        }
        .task(id: recipientInput) {
            let q = recipientInput.trimmingCharacters(in: .whitespacesAndNewlines)
            if q.count < 2 {
                contactMatches = []
                return
            }
            try? await Task.sleep(for: .milliseconds(250))
            if Task.isCancelled { return }
            contactMatches = (try? await repo.contacts(companyId: companyId, q: q, limit: 6).data) ?? []
        }
        .photosPicker(
            isPresented: $photosPickerOpen,
            selection: $photoSelection,
            maxSelectionCount: max(1, maxPhotos - (composer?.photos.count ?? 0)),
            matching: .images
        )
        .onChange(of: photoSelection) { _, items in
            guard !items.isEmpty else { return }
            photoSelection = []
            ingestPhotos(items)
        }
        .fullScreenCover(isPresented: $cameraOpen) {
            AttachmentCamera(onCapture: { data in
                cameraOpen = false
                guard let data, let composer else {
                    notify(t("thread.photoReadFailed"))
                    return
                }
                Task { await stagePhoto(data, composer: composer) }
            }, onCancel: { cameraOpen = false })
            .ignoresSafeArea()
        }
        .fileImporter(
            isPresented: $fileImporterOpen,
            allowedContentTypes: mmsImporterContentTypes,
            allowsMultipleSelection: true
        ) { result in
            stageMedia(result)
        }
        .sheet(isPresented: $templatePickerOpen) {
            TemplatePickerSheet(
                loadTemplates: { [repo, companyId] in
                    // #274: most-used first — see the thread picker.
                    try await repo.templates(companyId: companyId, byUse: true).data
                },
                onPick: { body, templateId in
                    templatePickerOpen = false
                    guard let composer else { return }
                    let current = composer.text
                    let next = current.isEmpty
                        ? body
                        : current + (current.hasSuffix(" ") ? "" : " ") + body
                    // #475: what the box holds AFTER the insert, so an append
                    // onto existing words is not later read as an edit.
                    templateUse = (id: templateId, body: next)
                    composer.onTextChange(next)
                }
            )
        }
        .confirmDialog(
            t("thread.lateThereTitle"),
            isPresented: Binding(
                get: { quietHoursPrompt != nil },
                set: { if !$0 { quietHoursPrompt = nil } }
            ),
            message: t(
                "thread.lateThereBody",
                ["time": localTimeLabel ?? t("thread.lateThereUnknown")]
            ),
            confirmLabel: t("thread.sendAnyway"),
            cancelLabel: t("thread.wait"),
            tone: .standard
        ) {
            if let pending = quietHoursPrompt {
                quietHoursPrompt = nil
                send(resend: pending)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            PaperIconButton(
                systemImage: "xmark",
                label: t("common.back"),
                action: onBack
            )
            Spacer()
            Text(t("thread.newTextTitle"))
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.muted500)
            Spacer()
            Color.clear.frame(width: 44, height: 44)
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
    }

    private var noNumberState: some View {
        VStack(spacing: 6) {
            Text(t("thread.numberNotReady"))
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Text(t("thread.numberNotReadyBody"))
            .font(.golos(12.5))
            .foregroundStyle(BrandColor.muted600)
            .multilineTextAlignment(.center)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func form(composer: ComposerState) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                recipientField
                contactMatchList

                if let localClock {
                    if localClock.quiet {
                        // Late there: the cream notice, and it says a confirm
                        // is coming so the dialog is not a surprise.
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: "clock")
                                .font(.scaled(IconSize.small, weight: .medium))
                                .foregroundStyle(BrandColor.overdueAmber)
                                .padding(.top, 1)
                            Text(
                                t("thread.theirTimeAskFirst", ["time": localClock.label])
                            )
                            .font(.golos(11.5))
                            .foregroundStyle(BrandColor.overdueAmber)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 13)
                        .padding(.vertical, 10)
                        .background(
                            BrandColor.cream,
                            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                        )
                        .padding(.top, 13)
                    } else if !TwoClocks.sameClock(localClock.label, TimestampFormat.clock(Date(), timeZone: .current)) {
                        // An ordinary hour is a FACT, not a warning: quiet text,
                        // no box, and no promise about the send — the server's
                        // per-state rule can still ask (Texas, Sunday).
                        Text(t("thread.theirTime", ["time": localClock.label]))
                            .font(.golos(11.5))
                            .foregroundStyle(BrandColor.muted500)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 13)
                            .padding(.top, 13)
                    }
                }

                fromNumberPicker

                bodyField(composer: composer)

                if !composer.photos.isEmpty {
                    PhotoChipsRow(photos: composer.photos) { id in
                        composer.photos.removeAll { $0.id == id }
                    }
                    .padding(.top, 4)
                }

                tools(composer: composer)
                    .padding(.top, 8)

                ComposerHints(
                    text: composer.text,
                    hasMedia: !composer.photos.isEmpty,
                    contactName: selectedContact?.name,
                    businessName: businessName,
                    // #393: a customer already signed to gets a plain text; a
                    // raw number is always a first, because either no contact
                    // row exists yet or the one that does was never signed to.
                    identificationSuffix: Signature.pending(
                        companySuffix: companySignature,
                        alreadySignedAt: selectedContact?.first_identification_sent_at
                    ),
                    // #274: a brand-new conversation has no visit booked yet, so
                    // those two tokens genuinely have nothing to resolve to —
                    // the note the preview shows is still the honest thing.
                    //
                    // AFTER identificationSuffix: a memberwise initialiser takes
                    // its arguments in declaration order, defaults or not.
                    contactAddress: selectedContact?.address,
                    senderName: senderName,
                    ourNumberE164: numbers
                        .first { $0.id == fromNumberId }?.number_e164
                )
                .padding(.top, 2)
            }
            .padding(18)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    @ViewBuilder
    private var recipientField: some View {
        VStack(alignment: .leading, spacing: 0) {
            FieldLabel(t("thread.toLabel")).padding([.horizontal, .bottom], 6)
            if let selectedContact {
                let recipientNumber = alternate?.phone_e164 ?? selectedContact.phone_e164
                HStack {
                    HStack(spacing: 8) {
                        Text(selectedContact.name ?? formatPhone(recipientNumber))
                            .font(.golos(13.5, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .phoneNumberCopyOnHold(selectedContact.name == nil ? recipientNumber : nil)
                        if alternate.map({ $0.opted_out == true }) ?? selectedContact.opted_out {
                            OptedOutBadge()
                        }
                        Button {
                            onContactChange(nil)
                        } label: {
                            Image(systemName: "xmark")
                                .font(.scaled(IconSize.small, weight: .semibold))
                                .foregroundStyle(BrandColor.muted600)
                        }
                        .accessibilityLabel(t("thread.clearRecipient"))
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(BrandColor.avatarTint))
                    Spacer()
                }
                .padding(9)
                .background(
                    BrandColor.paper,
                    in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                )
                if let phones = selectedContact.phones, !phones.isEmpty {
                    let main = SelectOption<String?>(
                        nil,
                        title: t("contactsTasks.phoneMain") + ", " + formatPhone(selectedContact.phone_e164),
                        copyValue: selectedContact.phone_e164
                    )
                    let other = phones.map { phone in
                        let label = [phone.label, formatPhone(phone.phone_e164),
                                     phone.opted_out == true ? t("contactsTasks.phoneOptedOut") : nil]
                            .compactMap { $0 }.joined(separator: ", ")
                        return SelectOption<String?>(phone.phone_e164, title: label, copyValue: phone.phone_e164)
                    }
                    SelectField(options: [main] + other, selected: alternateNumber, label: t("contactsTasks.numberField")) {
                        alternateNumber = $0
                    }
                }
            } else {
                TextField(
                    t("thread.recipientPlaceholder"),
                    text: $recipientInput
                )
                .font(.golos(15, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($toFocused)
                .padding(.horizontal, 15)
                .padding(.vertical, 13)
                .background(
                    BrandColor.paper,
                    in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                )
                .edge(
                    RoundedRectangle(cornerRadius: 16, style: .continuous),
                    toFocused ? BrandColor.ink : BrandColor.insetDeep,
                    lineWidth: toFocused ? 2 : 1.5
                )

                if let recipientHint {
                    Text(recipientHint)
                    .font(.golos(10.5))
                    .foregroundStyle(BrandColor.muted300)
                    .padding(.horizontal, 4)
                    .padding(.top, 5)
                }
            }
        }
    }

    @ViewBuilder
    private var contactMatchList: some View {
        if selectedContact == nil, !contactMatches.isEmpty {
            PaperCard {
                ForEach(contactMatches, id: \.id) { contact in
                    Button {
                        onContactChange(contact)
                        recipientInput = ""
                        contactMatches = []
                    } label: {
                        HStack(spacing: 10) {
                            InitialsAvatar(
                                name: contact.name ?? formatPhone(contact.phone_e164),
                                size: 32
                            )
                            VStack(alignment: .leading, spacing: 2) {
                                // The signs go to the next line before the name is cut for them.
                                WrappingRows(spacing: 6, lineSpacing: 3) {
                                    Text(contact.name ?? formatPhone(contact.phone_e164))
                                        .font(.golos(13.5, weight: .semibold))
                                        .foregroundStyle(BrandColor.ink)
                                        .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
                                    if blockedPhones.contains(contact.phone_e164) { BlockedBadge() }
                                    if contact.opted_out { OptedOutBadge() }
                                }
                                // Without a name, the number is the title already.
                                if contact.name != nil {
                                    Text(formatPhone(contact.phone_e164))
                                        .font(.golos(11))
                                        .foregroundStyle(BrandColor.muted500)
                                }
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 15)
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .phoneNumberCopyOnHold(contact.phone_e164)
                    if contact.id != contactMatches.last?.id {
                        RowDivider()
                    }
                }
            }
            .padding(.top, 10)
        }
    }

    @ViewBuilder
    private var fromNumberPicker: some View {
        // From-number picker (only when there's a real choice).
        if numbers.count > 1 {
            HStack(spacing: 8) {
                Text(t("thread.fromNumberLabel"))
                    .font(.golos(12, weight: .semibold))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
                SelectField(
                    options: numbers.map {
                        SelectOption($0.id, title: formatPhone($0.number_e164), copyValue: $0.number_e164)
                    },
                    selected: fromNumberId ?? numbers.first?.id ?? "",
                    label: t("thread.fromNumberLabel"),
                    onSelect: { fromNumberId = $0 }
                )
            }
            .padding(.top, 12)
        }
    }

    private func bodyField(composer: ComposerState) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            FieldLabel(t("thread.messageLabel")).padding([.horizontal, .bottom], 6)
            TextField(
                t("thread.textPlaceholder"),
                text: Binding(
                    get: { composer.text },
                    set: { composer.onTextChange(String($0.prefix(4096))) }
                ),
                axis: .vertical
            )
            .lineLimit(3 ... 8)
            .font(.golos(14))
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 15)
            .padding(.vertical, 14)
            .background(
                BrandColor.paper,
                in: RoundedRectangle(cornerRadius: 18, style: .continuous)
            )
            .edge(RoundedRectangle(cornerRadius: 18, style: .continuous), BrandColor.insetDeep, lineWidth: 1.5)
        }
        .padding(.top, 16)
    }

    private var sendBar: some View {
        Button {
            send()
        } label: {
            HStack(spacing: 10) {
                Text(sending ? t("thread.sending") : t("thread.sendText"))
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(canSend ? BrandColor.paper : BrandColor.muted500)
                Spacer()
                Image(systemName: "arrow.up")
                    .font(.scaled(IconSize.standard, weight: .semibold, inside: 42))
                    .foregroundStyle(canSend ? BrandColor.onLime : BrandColor.muted500)
                    .frame(width: 42, height: 42)
                    .background(
                        Circle().fill(canSend ? BrandColor.lime : BrandColor.insetDeep)
                    )
            }
            .padding(.leading, 22)
            .padding(.trailing, 8)
            .padding(.vertical, 8)
            .background(Capsule().fill(canSend ? BrandColor.ink : BrandColor.inset))
        }
        .buttonStyle(.plain)
        .disabled(!canSend)
        .padding(.horizontal, 18)
        .padding(.top, 12)
        .padding(.bottom, 12)
    }

    /// What else a first text can carry, and sending it later. One row, so the message and the
    /// button that sends it stay the two things to see.
    private func tools(composer: ComposerState) -> some View {
        WrappingRows(spacing: 8) {
            Menu {
                AttachmentSourceActions(
                    locale: appLocale,
                    onCamera: { cameraOpen = true },
                    onPhotos: { photosPickerOpen = true },
                    onFiles: { fileImporterOpen = true }
                )
            } label: {
                PaperIconButton.icon(systemImage: "paperclip", foreground: BrandColor.ink)
            }
            .disabled(composer.photos.count >= maxPhotos)
            .accessibilityLabel(t("thread.addToMessage"))
            Button(t("thread.savedReply")) { templatePickerOpen = true }
                .buttonStyle(.secondary)
                .controlSize(.small)
            Button(t("thread.sendLater")) { sendLaterOpen = true }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(!canSend)
        }
        .modifier(SendLaterFlow(
            clock: recipientE164.flatMap {
                Nanp.sendLaterClock($0, contactTimezone: selectedContact?.timezone)
            },
            choosing: $sendLaterOpen,
            picking: $pickTimeOpen,
            quiet: $quietSchedule,
            onSchedule: { at, confirmed in send(at: at, confirmed: confirmed) }
        ))
    }

    // MARK: - Sending

    private func notify(_ text: String) {
        noticeText = text
        noticeDismissTask?.cancel()
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { noticeText = nil }
        }
    }

    private func handleFailure(_ error: Error, body: ComposeBody) {
        sending = false
        if let apiError = error as? ApiError,
           apiError.code == ApiErrorCode.quietHoursConfirmationRequired {
            // lastIntent keeps its key — the confirmed resend replays under it.
            if let sendAt = body.send_at.flatMap(parseSnoozeInstant),
               case .needsQuietHoursConfirm(let localHour) = apiError.scheduleQuietHoursOutcome {
                quietSchedule = ScheduleQuietHoursConfirmation(sendAt: sendAt, localHour: localHour)
            } else {
                quietHoursPrompt = body
            }
            return
        }
        notify(error.userMessage)
    }

    private func dispatch(_ body: ComposeBody, key: String) {
        sending = true
        let name = selectedContact?.name.flatMap { $0.isBlank ? nil : $0 }
        let to = name ?? recipientE164.map { formatPhone($0) } ?? ""
        let photos = (composer?.photos ?? []).map { OutboxMediaBytes(contentType: $0.contentType, bytes: $0.bytes) }
        Task {
            do {
                let result = try await outbox.sendFirstText(
                    companyId: companyId, text: body, to: to, photos: photos, idempotencyKey: key
                )
                sending = false
                lastIntent = nil
                composer?.clearForSend()
                if let result {
                    onCreated(result.conversation.id)
                } else {
                    onKept(body.send_at != nil)
                }
            } catch {
                handleFailure(error, body: body)
            }
        }
    }

    private func send(resend: ComposeBody? = nil, at: Date? = nil, confirmed: Bool = false) {
        guard let composer else { return }
        if resend == nil, !canSend { return }
        let photos = composer.photos
        let bodyText = composer.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let recipientKey = recipientE164 else { return }
        let sendAt = at.map { ISO8601DateFormatter().string(from: $0) } ?? resend?.send_at
        let intentKey = ComposeIntentKey(
            recipient: recipientKey,
            body: bodyText,
            photoIds: photos.map(\.id),
            sendAt: sendAt
        )
        let key: String
        if let existing = lastIntent, existing.key == intentKey {
            key = existing.idempotencyKey
        } else {
            key = UUID().uuidString
        }
        lastIntent = (intentKey, key)

        let request: ComposeBody
        if let resend {
            request = resend.confirmed()
        } else {
            guard let fromNumberId else { return }
            // #475/#274: what it came from, and whether the crew changed it.
            // Compared once here rather than watched per keystroke.
            let used = templateUse
            request = ComposeBody(
                contact_id: selectedContact?.id,
                phone_e164: selectedContact == nil ? rawE164 : nil,
                phone_number_id: fromNumberId,
                body: bodyText,
                quiet_hours_confirmed: confirmed ? true : nil,
                media: nil,
                template_id: used?.id,
                template_edited: used.map {
                    $0.body.trimmingCharacters(in: .whitespacesAndNewlines)
                        != bodyText.trimmingCharacters(in: .whitespacesAndNewlines)
                },
                contact_phone_e164: selectedContact == nil ? nil : alternateNumber,
                send_at: sendAt
            )
        }
        dispatch(request, key: key)
    }

    /// Stage picked documents as outbound media. Same ceiling as photos (3 per
    /// text) because the server counts them the same way.
    private func stageMedia(_ result: Result<[URL], Error>) {
        guard let composer, case .success(let urls) = result else { return }
        var trimmed = false
        for url in urls {
            if composer.photos.count >= maxPhotos {
                trimmed = true
                break
            }
            switch stageMmsMedia(pickedURL: url, locale: appLocale) {
            case .ready(let media):
                composer.photos.append(media)
            case .rejected(let reason):
                notify(reason)
            }
        }
        if trimmed {
            notify(t("thread.attachLimitText", ["max": String(maxPhotos)]))
        }
    }

    private func ingestPhotos(_ items: [PhotosPickerItem]) {
        guard let composer else { return }
        Task {
            var trimmed = false
            for item in items {
                if composer.photos.count >= maxPhotos {
                    trimmed = true
                    break
                }
                guard let data = try? await item.loadTransferable(type: Data.self) else {
                    notify(t("thread.photoReadFailed"))
                    continue
                }
                await stagePhoto(data, composer: composer)
            }
            if trimmed {
                notify(t("thread.attachLimitPhotos", ["max": String(maxPhotos)]))
            }
        }
    }

    private func stagePhoto(_ data: Data, composer: ComposerState) async {
        let locale = appLocale
        switch await Task.detached(operation: { preparePhoto(data: data, locale: locale) }).value {
        case .ready(let photo):
            if composer.photos.count < maxPhotos { composer.photos.append(photo) }
        case .rejected(let reason):
            notify(reason)
        }
    }
}

// MARK: - Previews

#Preview("New conversation") {
    NewConversationLoaded(
        repo: MessagingRepository(
            api: ApiClient(sessionStore: SessionStore(), auth: SupabaseAuth())
        ),
        outbox: AppGraph().outbox,
        companyId: "co",
        numbers: [
            PhoneNumberSummary(
                id: "n1",
                status: "active",
                country: "CA",
                number_e164: "+16475550188",
                requested_area_code: "647",
                created_at: "2026-07-01T12:00:00Z",
                source: "provisioned",
                voice_enabled: true,
                suspended_at: nil,
                released_at: nil,
                failure_reason: nil,
                provision_attempts: nil,
                retrying: nil
            ),
        ],
        businessName: "Loonext Fencing",
        senderName: "Sam",
        companySignature: nil,
        selectedContact: nil,
        onContactChange: { _ in },
        onCreated: { _ in },
        onKept: { _ in },
        onBack: {}
    )
}
