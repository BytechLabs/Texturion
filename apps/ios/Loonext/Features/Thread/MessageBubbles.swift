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
    var canDeleteFile: @MainActor (AttachmentSummary) -> Bool = { _ in true }
    var onSendAgain: (@MainActor () -> Void)? = nil
    var onCall: (@MainActor () -> Void)? = nil
}

/// Room left on the side a text doesn't belong to.
let otherSide: CGFloat = 52

/// Which corner is tight says who is speaking; a note has none, because it is nobody's side.
func speechShape(_ direction: String) -> UnevenRoundedRectangle {
    let round: CGFloat = 18
    let tight: CGFloat = 5
    return UnevenRoundedRectangle(
        topLeadingRadius: round,
        bottomLeadingRadius: direction == MessageDirection.inbound ? tight : round,
        bottomTrailingRadius: direction == MessageDirection.outbound ? tight : round,
        topTrailingRadius: round,
        style: .continuous
    )
}

func messagePhoneLink(_ number: String) -> String { "loonext-message-phone://dial/\(number)" }

/// Words that can be pressed, inside `opensPressed`.
func pressable(_ words: String, opens link: String) -> AttributedString {
    var pressed = AttributedString(words)
    pressed.link = URL(string: link)
    pressed.underlineStyle = .single
    return pressed
}

extension View {
    /// What a press on `pressable` words does: a customer's page, what can be done with a number, or the rest of a list.
    func opensPressed(
        phone onSelect: (@MainActor (String) -> Void)?, others onAll: (@MainActor () -> Void)? = nil
    ) -> some View {
        environment(\.openURL, OpenURLAction { url in
            let id = String(url.path.dropFirst())
            if url.scheme == "loonext-contact", !id.isEmpty {
                MainActor.assumeIsolated { AppRouter.shared.openContactId = id }
                return .handled
            }
            if url.scheme == "loonext-others", let onAll {
                MainActor.assumeIsolated { onAll() }
                return .handled
            }
            guard url.scheme == "loonext-message-phone", url.host == "dial",
                  let onSelect, let number = Nanp.normalize(id)
            else { return .discarded }
            MainActor.assumeIsolated { onSelect(number) }
            return .handled
        })
    }
}

/// The task a text became, or the one a note is on.
func taskLink(of message: Message) -> MessageTaskLink? {
    message.promoted_task ?? message.promoted_tasks?.first ?? message.task
}

/// One message (D245): theirs on the left in green, ours on the right in ink, and a
/// note for the crew across the middle in yellow. It says its words and at most one
/// line under them; everything else is in the menu that a hold opens. A done message
/// is crossed out, with a check.
///
/// Mirrors `apps/web/src/components/thread/message-bubble.tsx`.
struct MessageBubble: View {
    let message: Message
    /// The customer, the teammate who wrote it, or the automation.
    let authorName: String
    /// The first of somebody else's in a row says whose they are.
    var namesSender = false
    /// Written by the only person here, so it needs no name.
    var ownNote = false
    /// The newest one says whether it arrived.
    var showsArrival = false
    /// The last of the texts that also went to these people.
    var showsOthers = false
    /// Somebody who can't write to the customer isn't told who gets a reply.
    var canReply = false
    /// The task it became, once the tasks are read.
    var task: WorkTask?
    /// The customer's own zone, when it is known.
    var theirZone: TimeZone?
    let onOpenFile: @MainActor (AttachmentSummary) -> Void
    /// #240: (attachmentId, variant) — see AttachmentMedia.
    let mintAttachmentUrl: @MainActor (String, String) async throws -> String
    let actions: MessageBubbleActions
    var onSelectPhone: (@MainActor (String) -> Void)?
    var reaction: String?
    var isGettingFiles = false

    @State private var selectingText = false
    @Environment(\.appLocale) private var appLocale

    private var outbound: Bool { message.direction == MessageDirection.outbound }
    private var note: Bool { message.direction == MessageDirection.note }
    private var done: Bool { message.done_at != nil }
    private var failed: Bool { outbound && message.status == MessageStatus.failed }

    var body: some View {
        VStack(alignment: outbound ? .trailing : .leading, spacing: 3) {
            if namesSender, !namedInside {
                // Read out with the words below, so it isn't a stop of its own.
                Text(authorName)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
                    .padding(.horizontal, 4)
                    .accessibilityHidden(true)
            }
            HStack(spacing: 6) {
                if done && outbound { doneCheck }
                said
                    .opacity(done ? 0.65 : 1)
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
                        details: messageDetails(
                            message, authorName: authorName, theirZone: theirZone, showsOthers: showsOthers, locale: appLocale
                        ),
                        onSelect: perform
                    )
                if done && !outbound { doneCheck }
            }
            .padding(.leading, outbound ? otherSide : 0)
            .padding(.trailing, outbound || note ? 0 : otherSide)
            if let reaction {
                Text(reaction)
                    .font(.golos(12))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(BrandColor.paper, in: Capsule())
            }
            lineUnder
        }
        .frame(maxWidth: .infinity, alignment: outbound ? .trailing : .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 3)
        .sheet(isPresented: $selectingText) { textToSelect }
    }

    /// At most one: who else got it, why it didn't go, that it arrived, or the task it became.
    @ViewBuilder
    private var lineUnder: some View {
        let unsent = failed || (outbound && message.status == MessageStatus.queued)
        let made = done || task?.task.done == true ? nil : taskLink(of: message)
        if showsOthers, let others = message.also_to, !others.isEmpty {
            OthersLine(others: others, replyGoesTo: canReply ? authorName : nil, onSelectPhone: onSelectPhone)
        } else if unsent || (showsArrival && made == nil) {
            DeliveryLine(message: message, actions: actions)
        } else if let made {
            TaskWords(link: made, isOurs: outbound, onOpen: actions.onOpenTask)
        }
    }

    private var doneCheck: some View {
        Image(systemName: "checkmark.circle")
            .font(.scaled(IconSize.standard))
            .foregroundStyle(BrandColor.muted500)
            .accessibilityLabel(AppStrings.translate(appLocale, "thread.done"))
    }

    private var textToSelect: some View {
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

    /// Whose words they are, for a reader who can't see the colour or the side.
    private var from: String {
        if note && ownNote { return AppStrings.translate(appLocale, "thread.noteOwn") }
        return AppStrings.translate(
            appLocale, note ? "thread.noteFrom" : "thread.messageAuthorPrefix", ["name": authorName]
        )
    }

    /// A photo has no room for a name, so there it stands above.
    private var namedInside: Bool { namesSender && !note && message.attachments.isEmpty }

    private var hasPhoneLinks: Bool {
        !note && onSelectPhone != nil && !MessagePhones.find(in: message.body).isEmpty
    }

    /// The words, with a text's files above them. A note's are inside the card, so an
    /// internal photo never looks like one the customer got.
    @ViewBuilder
    private var said: some View {
        if note {
            card
        } else {
            let content = VStack(alignment: outbound ? .trailing : .leading, spacing: 4) {
                media
                if !message.body.isBlank { words }
            }
            if !hasPhoneLinks && message.attachments.isEmpty {
                content.accessibilityElement(children: .combine)
            } else {
                content.accessibilityElement(children: .contain).accessibilityLabel(Text(from))
            }
        }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 1) {
            if namedInside {
                Text(authorName)
                    .font(.golos(13, weight: .semibold))
                    .foregroundStyle(ink)
                    .accessibilityHidden(true)
            }
            bodyWords
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(fill, in: speechShape(message.direction))
        .overlay { if failed { notDelivered } }
        .contentShape(.contextMenuPreview, speechShape(message.direction))
        .fixedSize(horizontal: false, vertical: true)
    }

    private var bodyWords: some View {
        Text(phoneBody)
            .font(.golos(16))
            .lineSpacing(3)
            .foregroundStyle(ink)
            .tint(ink)
            .strikethrough(done)
            .opensPressed(phone: onSelectPhone)
            .voiceOverLabel(hasPhoneLinks ? nil : "\(from) \(message.body)")
    }

    private var notDelivered: some View {
        speechShape(message.direction)
            .strokeBorder(
                BrandColor.destructive.opacity(0.6),
                style: StrokeStyle(lineWidth: 2, dash: [6, 4])
            )
            .allowsHitTesting(false)
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(from)
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.noteInk)
            if !message.body.isBlank {
                // #690: only an internal note draws references as chips. A
                // text to or from a customer is shown exactly as written.
                ReferencedText(
                    text: message.body, font: .golos(16), color: BrandColor.noteInk, strikethrough: done
                )
                .lineSpacing(3)
            }
            media
            if isGettingFiles {
                Text(AppStrings.translate(appLocale, "thread.addingFiles"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.noteInk)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(BrandColor.note, in: speechShape(message.direction))
        .contentShape(.contextMenuPreview, speechShape(message.direction))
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
            if isVideoWithStill(attachment.content_type, attachment.has_preview) {
                SignedVideoStill(
                    attachment: attachment,
                    mintUrl: mintAttachmentUrl,
                    onDelete: deleteAction(for: attachment)
                )
            } else {
                AttachmentFileChip(
                    attachment: attachment,
                    mintUrl: mintAttachmentUrl,
                    onOpen: { onOpenFile(attachment) },
                    onDelete: deleteAction(for: attachment)
                )
            }
        }
    }

    private func deleteAction(for attachment: AttachmentSummary) -> (@MainActor () -> Void)? {
        guard note, let delete = actions.onDeleteFile, actions.canDeleteFile(attachment) else { return nil }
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
            rendered += pressable(text.substring(with: range), opens: messagePhoneLink(phone.e164))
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

    private var fill: Color {
        // They never got it, so it isn't one of ours in the talk.
        if failed { return BrandColor.paper }
        return outbound ? BrandColor.ink : BrandColor.bubbleIn
    }

    private var ink: Color {
        outbound && !failed ? BrandColor.paper : BrandColor.ink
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
            Haptics.tap()
            actions.onMakeTask()
        case MessageActionId.openTask:
            Haptics.tap()
            if let made = taskLink(of: message) { actions.onOpenTask(made.id) }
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

/// Who, when and whether it arrived: what a text leaves out, said in its menu (D245).
func messageDetails(
    _ message: Message, authorName: String, theirZone: TimeZone?, showsOthers: Bool, locale: String?
) -> String {
    let at = parseWireTimestamp(message.created_at)
    var parts = [authorName, TimestampFormat.label(message.created_at, style: .clock, locale: locale)]
    if let at, let theirZone, theirZone.secondsFromGMT(for: at) != TimeZone.current.secondsFromGMT(for: at) {
        let time = TimestampFormat.clock(at, locale: locale, timeZone: theirZone)
        parts.append(AppStrings.translate(locale, "thread.sentTheirTime", ["time": time]))
    }
    if message.direction == MessageDirection.outbound, message.status == MessageStatus.delivered {
        parts.append(AppStrings.translate(locale, "thread.delivered"))
    }
    if message.edited_at != nil {
        parts.append(AppStrings.translate(locale, "contactsTasks.commentEdited"))
    }
    if !showsOthers, let others = message.also_to, !others.isEmpty {
        let said = alsoSentTo(others, locale: locale)
        parts.append(said.prefix(1).lowercased() + said.dropFirst())
    }
    return parts.joined(separator: ", ")
}

/// The one word under a text that is a task, and the way to open it. Its day is behind the line under the name. Gone once it is done.
private struct TaskWords: View {
    let link: MessageTaskLink
    let isOurs: Bool
    let onOpen: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button {
            onOpen(link.id)
        } label: {
            // Right under the text it belongs to. The press reaches past the words, not the layout.
            Text(AppStrings.translate(appLocale, "thread.task"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
                .padding(.horizontal, 4)
                .frame(minWidth: 48, minHeight: 24, alignment: isOurs ? .topTrailing : .topLeading)
                .contentShape(Rectangle().inset(by: -10))
        }
        .buttonStyle(.plain)
        .accessibilityHint(AppStrings.translate(appLocale, "thread.openTaskAria", ["title": link.title]))
    }
}

/// Whether the last text arrived, or why one didn't and the one thing to do about it.
private struct DeliveryLine: View {
    let message: Message
    let actions: MessageBubbleActions

    @Environment(\.appLocale) private var appLocale

    private struct FollowUp {
        let key: String
        let act: @MainActor () -> Void
    }

    private var failed: Bool { message.status == MessageStatus.failed }

    private var followUp: FollowUp? {
        let action = failed && !message.automated
            ? sendFailureAction(message.error_reason, message.error_code)
            : nil
        if action == .call, let call = actions.onCall {
            return FollowUp(key: "thread.callThemInstead", act: call)
        }
        if action == .sendAgain, let sendAgain = actions.onSendAgain,
           message.error_code != "send_interrupted", !message.body.isBlank {
            return FollowUp(
                key: "thread.sendAgain", act: message.isResentByServer ? actions.onRetry : sendAgain
            )
        }
        return message.retryable ? FollowUp(key: "thread.sendAgain", act: actions.onRetry) : nil
    }

    var body: some View {
        if let label = deliveryLabel(message, locale: appLocale) {
            // At a large text size the button goes under the words, so it is never squeezed out.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { row(label) }
                VStack(alignment: .trailing, spacing: 6) { row(label) }
            }
            .padding(.horizontal, 4)
        }
    }

    @ViewBuilder
    private func row(_ label: String) -> some View {
        Text(label)
            .font(.golos(13))
            .foregroundStyle(failed ? BrandColor.destructive : BrandColor.muted500)
        if let followUp {
            Button(AppStrings.translate(appLocale, followUp.key), action: followUp.act)
                .buttonStyle(.secondary)
                .controlSize(.small)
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
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(BrandColor.note, in: speechShape(MessageDirection.note))
                .padding(.horizontal, 16)
                .padding(.vertical, 3)
        } else {
            textBubble
        }
    }

    private var textBubble: some View {
        VStack(alignment: .trailing, spacing: 3) {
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
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.paper)
                }
                if !pending.body.isBlank {
                    Text(pending.body)
                        .font(.golos(16))
                        .lineSpacing(3)
                        .foregroundStyle(BrandColor.paper)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(BrandColor.ink.opacity(0.85), in: speechShape(MessageDirection.outbound))
            .fixedSize(horizontal: false, vertical: true)

            // #234: three states, three sentences. A queued message must never
            // read as one that is on its way — that is the whole point of the
            // outbox, and "Sending…" for a phone with no bars is a lie the
            // person only discovers when the customer says nobody got back to
            // them.
            Text(statusLine)
                .font(.golos(13))
                .foregroundStyle(
                    pending.blockedReason != nil ? BrandColor.destructive : BrandColor.muted500
                )

            if isWaiting {
                WrappingRows(spacing: 8) {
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
        .padding(.leading, otherSide)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.horizontal, 16)
        .padding(.vertical, 3)
    }
}

/// When a stretch of talk began: "Today 8:27 AM".
struct TimeHeadingLine: View {
    let label: String

    var body: some View {
        Text(label)
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted500)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .accessibilityAddTraits(.isHeader)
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
    @Environment(FileHolds.self) private var holds: FileHolds?

    private var isHeld: Bool { attachment.isHeld(by: holds) }

    var body: some View {
        Group {
            if isHeld {
                HeldPhoto(
                    file: attachment,
                    name: attachment.file_name ?? AppStrings.translate(appLocale, "thread.photo")
                )
                .frame(width: 220, height: 140)
            } else if failed {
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
        .task(id: [attachment.id, String(isHeld), String(mintKey)]) {
            guard url == nil, !failed, !isHeld else { return }
            do {
                let minted = try await mintUrl(attachment.id, "preview")
                url = URL(string: minted)
                if url == nil { failed = true }
            } catch {
                if error.isFileOnHold, let holds {
                    holds.set(attachment, isHeld: true)
                } else {
                    failed = true
                }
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
/// failed one with its retry control, an internal note, a call and a queued send. Drawn from the shipping views so the #238 audit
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
    func bubble(_ message: Message, author: String) -> MessageBubble {
        MessageBubble(
            message: message,
            authorName: author,
            onOpenFile: { _ in },
            mintAttachmentUrl: { _, _ in throw URLError(.badURL) },
            actions: actions
        )
    }
    return ScrollView {
        VStack(spacing: 0) {
            TimeHeadingLine(label: "Today 8:00 AM")
            bubble(
                fixtureMessage("m1", MessageDirection.inbound, "Can you come by Tuesday morning?", status: MessageStatus.received),
                author: "Maria"
            )
            bubble(fixtureMessage("m2", MessageDirection.outbound, "Yes, 9am works.", status: MessageStatus.delivered), author: "Dana")
            bubble(fixtureMessage("m3", MessageDirection.outbound, "On my way.", status: MessageStatus.failed), author: "Dana")
            bubble(fixtureMessage("m4", MessageDirection.note, "Gate code is 4411."), author: "Dana")
            CallPill(sentence: "Missed call", time: nil, kind: .missed) {}
                .padding(.horizontal, 16)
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
    .background(BrandColor.talk)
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

private extension View {
    /// Leaves what VoiceOver reads alone when there is no label. SwiftUI's own switch for
    /// this needs iOS 18.
    @ViewBuilder
    func voiceOverLabel(_ label: String?) -> some View {
        if let label {
            accessibilityLabel(Text(verbatim: label))
        } else {
            self
        }
    }
}
