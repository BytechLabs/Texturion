import SwiftUI
import UIKit

/// The actions a message bubble can fire: the context-menu items (iOS idiom
/// for the Android long-press sheet — same actions, same gating rules) plus
/// opening the message's linked task from its tappable task indicator (#217).
struct MessageBubbleActions {
    let onToggleDone: @MainActor () -> Void
    let onTogglePin: @MainActor () -> Void
    let onRetry: @MainActor () -> Void
    let onMakeTask: @MainActor () -> Void
    let onCopied: @MainActor () -> Void
    /// Open the detail of the task this message links to (#217).
    let onOpenTask: @MainActor (String) -> Void
    /// #691: delete this message or note. Nil hides the menu item, for whoever
    /// has no `records.delete` and didn't write it.
    var onDelete: (@MainActor () -> Void)? = nil
    /// Nil unless this member wrote the note.
    var onEdit: (@MainActor () -> Void)? = nil
    /// Nil when the member may not write notes.
    var onAddFiles: (@MainActor (NoteFileSource) -> Void)? = nil
    /// Only a note's files can be deleted. What a customer sent or was sent stays.
    var onDeleteFile: (@MainActor (AttachmentSummary) -> Void)? = nil
    var onSendAgain: (@MainActor () -> Void)? = nil
    var onCall: (@MainActor () -> Void)? = nil
}

/// One message bubble: inbound paper left, outbound ink right, internal note
/// a cream well centered ("Paper & Olive", screens 21/30). Long-press opens
/// the standard iOS context menu with copy / done / pin / retry / make-a-task
/// (the Android action sheet's twin).
struct MessageBubble: View {
    let message: Message
    let authorName: String?
    let doneByName: String?
    let onOpenFile: @MainActor (AttachmentSummary) -> Void
    /// #240: (attachmentId, variant) — see AttachmentMedia.
    let mintAttachmentUrl: @MainActor (String, String) async throws -> String
    let actions: MessageBubbleActions
    var onSelectPhone: (@MainActor (String) -> Void)? = nil
    var reaction: String? = nil
    var isGettingFiles = false

    @State private var selectingText = false
    @Environment(\.appLocale) private var appLocale

    private var outbound: Bool { message.direction == MessageDirection.outbound }
    private var note: Bool { message.direction == MessageDirection.note }
    private var done: Bool { message.done_at != nil }

    private var noteByline: String {
        let author = authorName ?? AppStrings.translate(appLocale, "thread.internalNote")
        guard message.edited_at != nil else { return author }
        return author + ", " + AppStrings.translate(appLocale, "contactsTasks.commentEdited")
    }

    var body: some View {
        VStack(alignment: horizontalAlignment, spacing: 2) {
            accessibleBubble
                // #712: the long-press menu is the message's one action list.
                .recordContextMenu(
                    messageActions(
                        message,
                        viewer: RecordViewer(
                            canWrite: actions.onAddFiles != nil,
                            canDelete: actions.onDelete != nil
                        ),
                        canEdit: actions.onEdit != nil,
                        fileSources: NoteFileSource.available
                    ),
                    exactTime: bubbleExactTime,
                    onSelect: perform
                )
            if let reaction {
                Text(reaction)
                    .font(.golos(12))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(.regularMaterial, in: Capsule())
            }
            MessageMetaLine(
                message: message,
                authorName: authorName,
                doneByName: doneByName,
                onRetry: actions.onRetry,
                onOpenTask: actions.onOpenTask,
                onSendAgain: actions.onSendAgain,
                onCall: actions.onCall
            )
        }
        .frame(maxWidth: .infinity, alignment: frameAlignment)
        .padding(.horizontal, 16)
        .padding(.vertical, 3)
        .sheet(isPresented: $selectingText) {
            NavigationStack {
                SelectableMessageText(text: message.body)
                    .padding(16)
                    .navigationTitle(AppStrings.translate(appLocale, "thread.selectMessageText"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        SheetDismissAction(placement: .confirmationAction) {
                            Button(AppStrings.translate(appLocale, "common.close")) {
                                selectingText = false
                            }
                        }
                    }
            }
        }
    }

    private var horizontalAlignment: HorizontalAlignment {
        if note { return .center }
        return outbound ? .trailing : .leading
    }

    private var frameAlignment: Alignment {
        if note { return .center }
        return outbound ? .trailing : .leading
    }

    private var authorPrefix: String {
        let name = authorName
            ?? AppStrings.translate(appLocale, outbound ? "inbox.teammateFallback" : "thread.messageSenderContact")
        return AppStrings.translate(appLocale, "thread.messageAuthorPrefix", ["name": name])
    }

    @ViewBuilder
    private var accessibleBubble: some View {
        let text = note ? AttributedString("") : phoneBody
        let hasPhoneLinks = text.runs.contains { $0.link != nil }
        let content = bubble(text: text, hasPhoneLinks: hasPhoneLinks)
        if !note && !hasPhoneLinks && message.attachments.isEmpty {
            content.accessibilityElement(children: .combine)
        } else if !note && (hasPhoneLinks || message.body.isBlank) {
            content
                .accessibilityElement(children: .contain)
                .accessibilityLabel(Text(authorPrefix))
        } else {
            content
        }
    }

    private func bubble(text: AttributedString, hasPhoneLinks: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if note {
                HStack(spacing: 4) {
                    Image(systemName: "lock")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .foregroundStyle(BrandColor.muted700)
                    Text(noteByline)
                    .font(.golos(11, weight: .semibold))
                    .foregroundStyle(BrandColor.muted700)
                }
            }

            if !note { media }

            if !message.body.isBlank {
                if note {
                    // #690: only an internal note draws references as chips. A
                    // text to or from a customer is shown exactly as written.
                    ReferencedText(
                        text: message.body,
                        font: .golos(14),
                        color: bodyColor,
                        strikethrough: done
                    )
                } else {
                    Text(text)
                        .font(.golos(14))
                        .foregroundStyle(bodyColor)
                        .tint(bodyColor)
                        .strikethrough(done)
                        .environment(\.openURL, OpenURLAction { url in
                            guard url.scheme == "loonext-message-phone", url.host == "dial",
                                  let onSelectPhone,
                                  let number = Nanp.normalize(String(url.path.dropFirst()))
                            else { return .discarded }
                            MainActor.assumeIsolated { onSelectPhone(number) }
                            return .handled
                        })
                        .accessibilityLabel("\(authorPrefix) \(message.body)", isEnabled: !hasPhoneLinks)
                }
            }

            if note {
                media
                if isGettingFiles {
                    Text(AppStrings.translate(appLocale, "thread.addingFiles"))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted700)
                }
                if let taskLink = message.task ?? message.promoted_task {
                    Button {
                        actions.onOpenTask(taskLink.id)
                    } label: {
                        Text(
                            AppStrings.translate(
                                appLocale,
                                "thread.noteOnTask",
                                ["title": taskLink.title]
                            )
                        )
                        .font(.golos(12, weight: .medium))
                        .underline()
                        .foregroundStyle(BrandColor.ink)
                        .padding(.top, 2)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        AppStrings.translate(
                            appLocale,
                            "thread.openTaskNamed",
                            ["title": taskLink.title]
                        )
                    )
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(bubbleBackground)
        .frame(maxWidth: note ? 340 : 300, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// Photos, then recordings, then other files, each with its own way to open.
    @ViewBuilder
    private var media: some View {
        ForEach(imageAttachments, id: \.id) { attachment in
            SignedAttachmentImage(
                attachment: attachment,
                mintUrl: mintAttachmentUrl,
                onDelete: deleteAction(for: attachment)
            )
        }
        ForEach(audioAttachments, id: \.id) { attachment in
            SignedAudioAttachment(
                attachment: attachment,
                mintUrl: mintAttachmentUrl,
                onDelete: deleteAction(for: attachment)
            )
        }
        ForEach(otherAttachments, id: \.id) { attachment in
            AttachmentFileChip(
                attachment: attachment,
                mintUrl: mintAttachmentUrl,
                onOpen: { onOpenFile(attachment) },
                onDelete: deleteAction(for: attachment)
            )
        }
    }

    private func deleteAction(for attachment: AttachmentSummary) -> (@MainActor () -> Void)? {
        guard note, let delete = actions.onDeleteFile else { return nil }
        return { delete(attachment) }
    }

    private var imageAttachments: [AttachmentSummary] {
        message.attachments.filter { MediaKind.of($0.content_type) == .image }
    }

    private var phoneBody: AttributedString {
        let body = message.body
        guard onSelectPhone != nil else { return AttributedString(body) }
        let text = body as NSString
        var rendered = AttributedString()
        var offset = 0
        for phone in MessagePhones.find(in: body) {
            rendered += AttributedString(text.substring(with: NSRange(location: offset, length: phone.start - offset)))
            let range = NSRange(location: phone.start, length: phone.end - phone.start)
            var number = AttributedString(text.substring(with: range))
            number.link = URL(string: "loonext-message-phone://dial/\(phone.e164)")
            number.underlineStyle = .single
            rendered += number
            offset = phone.end
        }
        rendered += AttributedString(text.substring(from: offset))
        return rendered
    }

    private var audioAttachments: [AttachmentSummary] {
        message.attachments.filter { MediaKind.of($0.content_type) == .audio }
    }

    private var otherAttachments: [AttachmentSummary] {
        message.attachments.filter {
            let kind = MediaKind.of($0.content_type)
            return kind != .image && kind != .audio
        }
    }

    private var bodyColor: Color {
        if note { return BrandColor.ink }
        return outbound ? BrandColor.canvas : BrandColor.ink
    }

    @ViewBuilder
    private var bubbleBackground: some View {
        if note {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(BrandColor.cream)
        } else if outbound {
            UnevenRoundedRectangle(
                topLeadingRadius: 20,
                bottomLeadingRadius: 20,
                bottomTrailingRadius: 6,
                topTrailingRadius: 20,
                style: .continuous
            )
            .fill(BrandColor.ink)
        } else {
            UnevenRoundedRectangle(
                topLeadingRadius: 20,
                bottomLeadingRadius: 6,
                bottomTrailingRadius: 20,
                topTrailingRadius: 20,
                style: .continuous
            )
            .fill(BrandColor.paper)
            .shadow(color: BrandColor.inkFixed.opacity(0.05), radius: 2, y: 1)
        }
    }

    /// #720: the exact time with its zone; the quiet line under a bubble shows only the clock.
    private var bubbleExactTime: String? {
        let exact = TimestampFormat.exact(message.created_at, locale: appLocale)
        return exact.isEmpty ? nil : exact
    }

    /// Runs one action from the menu. The ids are `MessageActionId`'s.
    private func perform(_ id: String, choice: String?) {
        switch id {
        case MessageActionId.copyText:
            Haptics.tap()
            UIPasteboard.general.string = message.body
            actions.onCopied()
        case MessageActionId.selectText:
            selectingText = true
        case MessageActionId.done:
            // Marking done COMMITS and unmarking is a light touch — the same split
            // the tasks list makes, because it is the same act from another surface.
            if message.done_at == nil { Haptics.confirm() } else { Haptics.tap() }
            actions.onToggleDone()
        case MessageActionId.pin:
            Haptics.tap()
            actions.onTogglePin()
        case MessageActionId.edit:
            Haptics.tap()
            actions.onEdit?()
        case MessageActionId.retry:
            // A retry is a send, and a send commits.
            Haptics.confirm()
            actions.onRetry()
        case MessageActionId.makeTask:
            Haptics.confirm()
            actions.onMakeTask()
        case MessageActionId.addFiles:
            Haptics.tap()
            if let source = choice.flatMap(NoteFileSource.init(rawValue:)) { actions.onAddFiles?(source) }
        case MessageActionId.delete:
            Haptics.tap()
            actions.onDelete?()
        default:
            break
        }
    }
}

private struct SelectableMessageText: UIViewRepresentable {
    let text: String

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = true
        view.dataDetectorTypes = []
        view.font = UIFontMetrics(forTextStyle: .body).scaledFont(for: .golos(16))
        view.adjustsFontForContentSizeCategory = true
        view.backgroundColor = .clear
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        if view.text != text { view.text = text }
    }
}

/// The quiet line under a bubble: time · delivery state · done · pin · task.
private struct MessageMetaLine: View {
    let message: Message
    /// The teammate who sent this, for an outbound message in a shared inbox.
    let authorName: String?
    let doneByName: String?
    let onRetry: @MainActor () -> Void
    let onOpenTask: @MainActor (String) -> Void
    let onSendAgain: (@MainActor () -> Void)?
    let onCall: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale

    /// The stone task indicator (shared by the plain and tappable arms so the
    /// visual is identical whether or not a link id resolved).
    private var taskIcon: some View {
        Image(systemName: "checklist")
            .font(.scaled(IconSize.small))
            .foregroundStyle(BrandColor.muted300)
    }

    private var timeAndDelivery: String {
        var parts: [String] = []
        parts.append(bubbleTime(message.created_at))
        if message.direction == MessageDirection.outbound,
           let delivery = deliveryLabel(message, locale: appLocale) {
            parts.append(delivery)
        }
        return parts.joined(separator: ", ")
    }

    private func failureButton(_ key: String, action: @escaping @MainActor () -> Void) -> some View {
        Button(action: action) {
            Text(AppStrings.translate(appLocale, key))
                .font(.golos(10.5, weight: .bold))
                .foregroundStyle(BrandColor.destructive)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(BrandColor.destructiveContainer, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    var body: some View {
        let failed = message.status == MessageStatus.failed
        // #241: the reason, not the vendor code it was derived from.
        let optedOut = failed
            && failureReasonOf(message.error_reason, message.error_code) == .optOut
        let timeAndStatus = timeAndDelivery
        let name = message.direction == MessageDirection.outbound
            ? authorName.map { "\($0), " } ?? ""
            : ""
        let action = failed && !message.automated
            ? sendFailureAction(message.error_reason, message.error_code)
            : nil

        HStack(spacing: 6) {
            if message.pinned_at != nil {
                Image(systemName: "pin.fill")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted300)
                    .accessibilityLabel(
                        AppStrings.translate(appLocale, "thread.pinned")
                    )
            }
            if let links = message.promoted_tasks, links.count > 1 {
                Menu {
                    ForEach(links, id: \.id) { link in
                        Button(link.title) { onOpenTask(link.id) }
                    }
                } label: {
                    taskIcon.padding(6)
                }
                .accessibilityLabel(AppStrings.translate(appLocale, "thread.tasksFromSource"))
            } else if message.has_task || message.promoted_task != nil {
                if let taskId = message.linkedTaskId {
                    Button {
                        onOpenTask(taskId)
                    } label: {
                        // Pad the 10pt glyph to a ~22pt hit target (a bare icon
                        // is far under the 44pt HIG minimum); negative margin
                        // keeps the visual footprint unchanged. Mirrors Android.
                        taskIcon
                            .padding(6)
                            .contentShape(Rectangle())
                            .padding(-6)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        AppStrings.translate(appLocale, "thread.openTask")
                    )
                } else {
                    taskIcon.accessibilityLabel(
                        AppStrings.translate(appLocale, "thread.hasTask")
                    )
                }
            }
            Text(name + timeAndStatus)
                .font(.golos(10.5))
                .accessibilityLabel(Text(timeAndStatus))
                .foregroundStyle(
                    failed && !optedOut
                        ? AnyShapeStyle(BrandColor.destructive)
                        : AnyShapeStyle(BrandColor.muted300)
                )
            if action == .call, let onCall {
                failureButton("thread.callThemInstead", action: onCall)
            } else if action == .sendAgain, let onSendAgain,
                      message.error_code != "send_interrupted", !message.body.isBlank {
                failureButton("thread.sendAgain", action: onSendAgain)
            } else if message.retryable {
                failureButton("thread.retry", action: onRetry)
            }
            if message.done_at != nil {
                Text(
                    doneByName.map { AppStrings.translate(appLocale, "thread.doneBy", ["name": $0]) }
                        ?? AppStrings.translate(appLocale, "thread.done")
                )
                .font(.golos(10.5))
                .foregroundStyle(BrandColor.muted300)
            }
        }
    }
}

/// A locally-queued send awaiting the server's queued row.
///
/// #234: the actions appear only once the message is DURABLY queued — waiting
/// for signal, or stopped and asking. A send that is simply in flight is a
/// second long and offering to cancel it invites a race with its own success.
/// *Applying: the Zen of Clarity — a control appears when there is a decision
/// to make, not on every row that might one day have one.*
struct PendingBubble: View {
    let pending: PendingSend
    var onSendNow: @MainActor () -> Void = {}
    var onDelete: @MainActor () -> Void = {}
    var onDeleteNote: @MainActor () -> Void = {}

    @Environment(\.appLocale) private var appLocale

    private var statusLine: String {
        if let reason = pending.blockedReason { return reason }
        return AppStrings.translate(
            appLocale,
            pending.queued ? "thread.queuedOffline" : "thread.sending"
        )
    }

    private var isWaiting: Bool { pending.queued || pending.blockedReason != nil }

    var body: some View {
        if let note = pending.note {
            WaitingNoteText(note: note, onRetry: onSendNow, onDelete: onDeleteNote)
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .background(BrandColor.cream, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .frame(maxWidth: 340)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 16)
                .padding(.vertical, 3)
        } else {
            textBubble
        }
    }

    private var textBubble: some View {
        VStack(alignment: .trailing, spacing: 2) {
            VStack(alignment: .leading, spacing: 2) {
                if pending.mediaCount > 0 {
                    Text(
                        pending.mediaCount == 1
                            ? AppStrings.translate(appLocale, "thread.onePhoto")
                            : AppStrings.translate(
                                appLocale,
                                "thread.manyPhotos",
                                ["count": String(pending.mediaCount)]
                            )
                    )
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.canvas)
                }
                if !pending.body.isBlank {
                    Text(pending.body)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.canvas)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(
                UnevenRoundedRectangle(
                    topLeadingRadius: 20,
                    bottomLeadingRadius: 20,
                    bottomTrailingRadius: 6,
                    topTrailingRadius: 20,
                    style: .continuous
                )
                .fill(BrandColor.ink.opacity(0.65))
            )
            .frame(maxWidth: 300, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)

            // #234: three states, three sentences. A queued message must never
            // read as one that is on its way — that is the whole point of the
            // outbox, and "Sending…" for a phone with no bars is a lie the
            // person only discovers when the customer says nobody got back to
            // them.
            Text(statusLine)
                .font(.golos(10.5))
                .foregroundStyle(
                    pending.blockedReason != nil ? BrandColor.destructive : BrandColor.muted300
                )

            if isWaiting {
                HStack(spacing: 8) {
                    // "Send now" leads because it is what the person wants in
                    // every case that put a control here: the bars came back,
                    // the cap reset, the old message still matters.
                    Button(
                        AppStrings.translate(appLocale, "thread.sendNow"),
                        action: onSendNow
                    )
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                    Button(
                        AppStrings.translate(appLocale, "common.delete"),
                        action: onDelete
                    )
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
                .buttonStyle(.plain)
                .padding(.top, 1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.horizontal, 16)
        .padding(.vertical, 3)
    }
}

/// Centered system event line ("Dana moved this to Closed").
///
/// #465: a line that NAMES something the reader can go to (a task, the message
/// a done line quotes) takes them there. The rest state has to say so on its
/// own — there is no hover on a phone — so the sentence carries a dotted
/// underline. Lines that name nothing stay exactly as quiet as they were, and
/// stay plain `Text` so VoiceOver does not announce a button that isn't one.
struct EventLine: View {
    let text: String
    let timeIso: String
    /// A transcribed voicemail's words, shown under the line. Nil otherwise.
    var transcript: String?
    var voicemailIntake: VoicemailIntake? = nil
    /// Where this line goes, if anywhere. Nil leaves the line inert.
    var onTap: (@MainActor () -> Void)?
    /// Read out in place of the bare sentence, so the target is spoken too.
    var tapLabel: String?
    /// An action beside the line, e.g. "Make a task" on an answered call (D64).
    var trailing: AnyView?
    @Environment(\.appLocale) private var appLocale

    // `.underline` is a Text modifier and must be applied while this is still
    // a Text — after `.foregroundStyle` it no longer is.
    private var sentence: some View {
        Text("\(text), \(bubbleTime(timeIso))")
            .underline(onTap != nil, pattern: .dot)
            .font(.golos(11))
            .foregroundStyle(BrandColor.muted400)
    }

    var body: some View {
        VStack(spacing: 3) {
            HStack(spacing: 4) {
                if let onTap {
                    Button(action: onTap) {
                        sentence
                            .padding(.vertical, 8)
                            .contentShape(Rectangle())
                    }
                        .buttonStyle(.plain)
                        .accessibilityLabel(tapLabel ?? text)
                        .accessibilityAddTraits(.isButton)
                } else {
                    sentence
                }
                if let trailing { trailing }
            }
            let intake = voicemailIntake?.localisedLines(appLocale) ?? []
            if !intake.isEmpty { VoicemailIntakeSummary(lines: intake) }
            // The voicemail's words, right where the message is. Without them
            // this line only says a voicemail exists, which still leaves the
            // reader having to go and play it.
            if let transcript {
                VoicemailTranscript(text: transcript)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 24)
        .padding(.vertical, 6)
    }
}

/// Centered day label ("Today"). Screens 21/30 drop the hairlines; the label
/// alone carries the break.
struct DayDividerLine: View {
    let label: String

    var body: some View {
        Text(label)
            .font(.golos(12, weight: .semibold))
            .foregroundStyle(BrandColor.muted300)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
    }
}

/// Inline MMS image via a short-lived signed URL minted per view (BINDING:
/// never cached). One automatic re-mint on load failure covers expiry races;
/// after that, an honest tap-to-retry chip.
struct SignedAttachmentImage: View {
    let attachment: AttachmentSummary
    let mintUrl: @MainActor (String, String) async throws -> String
    var onDelete: (@MainActor () -> Void)?

    @State private var url: URL?
    @State private var mintKey = 0
    @State private var autoRetried = false
    @State private var failed = false
    @State private var open = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            if failed {
                Text(AppStrings.translate(appLocale, "thread.photoUnavailable"))
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
                    .onTapGesture {
                        autoRetried = false
                        url = nil
                        mintKey += 1
                    }
            } else if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .success(let image):
                        Button { open = true } label: {
                            image
                                .resizable()
                                .aspectRatio(contentMode: .fill)
                                .frame(maxWidth: 240)
                                .frame(height: 180)
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(AppStrings.translate(appLocale, "thread.openPhoto"))
                        .fullScreenCover(isPresented: $open) {
                            AttachmentViewer(
                                label: attachment.file_name ?? AppStrings.translate(appLocale, "thread.photo"),
                                contentType: attachment.content_type,
                                fileName: attachment.file_name,
                                previewImage: image,
                                mintOriginal: { try await mintUrl(attachment.id, "original") },
                                onDelete: onDelete
                            )
                        }
                    case .failure:
                        loadingPlaceholder
                            .onAppear {
                                if autoRetried {
                                    failed = true
                                } else {
                                    autoRetried = true
                                    self.url = nil
                                    mintKey += 1
                                }
                            }
                    default:
                        loadingPlaceholder
                    }
                }
            } else {
                loadingPlaceholder
            }
        }
        .task(id: "\(attachment.id)|\(mintKey)") {
            guard url == nil, !failed else { return }
            do {
                let minted = try await mintUrl(attachment.id, "preview")
                url = URL(string: minted)
                if url == nil { failed = true }
            } catch {
                failed = true
            }
        }
        .padding(.bottom, 4)
    }

    private var loadingPlaceholder: some View {
        RoundedRectangle(cornerRadius: 14, style: .continuous)
            .fill(BrandColor.avatarTint)
            .frame(width: 220, height: 140)
            .overlay(ProgressView())
    }
}

// MARK: - Accessibility audit fixture

#if DEBUG
/// A thread as a screen reader meets it: an inbound text, a delivered reply, a
/// failed one with its retry control, an internal note, two timeline events (one
/// a link) and a queued send. Drawn from the shipping views so the #238 audit
/// inspects what customers get.
@MainActor
func threadTimelineFixture() -> some View {
    let actions = MessageBubbleActions(
        onToggleDone: {},
        onTogglePin: {},
        onRetry: {},
        onMakeTask: {},
        onCopied: {},
        onOpenTask: { _ in }
    )
    func bubble(_ message: Message, author: String? = nil) -> MessageBubble {
        MessageBubble(
            message: message,
            authorName: author,
            doneByName: nil,
            onOpenFile: { _ in },
            mintAttachmentUrl: { _, _ in throw URLError(.badURL) },
            actions: actions
        )
    }
    return ScrollView {
        VStack(spacing: 0) {
            DayDividerLine(label: "Today")
            bubble(
                fixtureMessage("m1", MessageDirection.inbound, "Can you come by Tuesday morning?", status: MessageStatus.received),
                author: "Maria"
            )
            bubble(fixtureMessage("m2", MessageDirection.outbound, "Yes, 9am works.", status: MessageStatus.delivered), author: "Dana")
            bubble(fixtureMessage("m3", MessageDirection.outbound, "On my way.", status: MessageStatus.failed), author: "Dana")
            bubble(fixtureMessage("m4", MessageDirection.note, "Gate code is 4411."), author: "Dana")
            EventLine(text: "assigned to Dana", timeIso: "2026-07-15T12:00:00Z")
            EventLine(
                text: "Missed call",
                timeIso: "2026-07-15T12:01:00Z",
                onTap: {},
                tapLabel: "open the call"
            )
            PendingBubble(
                pending: PendingSend(
                    localId: "p1",
                    body: "Sending this",
                    mediaCount: 0,
                    createdAt: "2026-07-15T12:02:00Z",
                    idempotencyKey: "k1",
                    queued: true
                )
            )
        }
        .padding(.vertical, 8)
    }
    .background(BrandColor.canvas)
}

/// Built by decoding, the way the app gets messages: the memberwise
/// initialiser is order-sensitive and this only compiles in CI.
private func fixtureMessage(_ id: String, _ direction: String, _ body: String, status: String? = nil) -> Message {
    let statusJson = status.map { "\"\($0)\"" } ?? "null"
    let json = """
    {
      "id": "\(id)",
      "conversation_id": "c1",
      "direction": "\(direction)",
      "body": "\(body)",
      "status": \(statusJson),
      "created_at": "2026-07-15T12:00:00Z"
    }
    """
    return try! JSONDecoder().decode(Message.self, from: Data(json.utf8))
}
#endif
