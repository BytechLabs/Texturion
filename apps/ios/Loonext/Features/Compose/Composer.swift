import Observation
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

enum ComposerMode: String, Equatable, Sendable {
    case text
    case note
}

/// Loonext amber — notes/overdue accent (mirrors the Android NoteAmber twin),
/// now aliased onto the Paper & Olive amber tokens so both themes come free.
enum NoteAmber {
    static let bg = BrandColor.amberBg
    static let ink = BrandColor.overdueAmber
    static let line = BrandColor.overdueAmber.opacity(0.35)
}

/// Composer state hoisted out of the UI so the thread controller can restore a
/// failed send. Text persists as a per-conversation client draft (the server
/// keeps none) with a debounced write.
@MainActor
@Observable
final class ComposerState {
    private let draftKey: String
    private let drafts: ComposerDrafts

    private(set) var text = ""
    var mode: ComposerMode = .text {
        didSet {
            if oldValue != mode, !text.isBlank { queueDraftSave() }
        }
    }
    var photos: [StagedPhoto] = []
    var files: [StagedFile] = []
    /// The phone is making a video smaller for this note, which can't be saved before (D343).
    /// The work on a video picked for a note. The note waits for it.
    var preparingVideo: Task<Void, Never>?

    /// #294: whether these photos are the before or the after.
    ///
    /// Nil unless somebody says otherwise. Defaulting to "before" would mislabel most
    /// notes, and a job record that is confidently wrong is worse than one that says
    /// nothing.
    var workPhase: String?

    /// Teammates named on a NOTE draft. Ids come from what was picked, never
    /// from re-reading the draft for "@name": display names are neither unique
    /// nor prefix-free, so parsing notifies the wrong people. Deleting a name
    /// from the text still withdraws that mention at send time.
    private(set) var picked: [PickedMention] = []

    @ObservationIgnored private var saveTask: Task<Void, Never>?

    init(draftKey: String, drafts: ComposerDrafts) {
        self.draftKey = draftKey
        self.drafts = drafts
        text = drafts.load(draftKey)
        mode = text.isEmpty ? .text : drafts.loadMode(draftKey)
        // The picks ride with the words; restoring one without the other makes
        // the draft lie about who it will notify.
        picked = mode == .note ? drafts.loadMentions(draftKey) : []
    }

    func addMention(_ mention: PickedMention) {
        picked.append(mention)
        queueDraftSave()
    }

    /// #408: when this draft began — the moment the composer first held text.
    ///
    /// Held in memory rather than persisted with the draft, deliberately. A
    /// draft restored after the app was killed has no start moment we can
    /// honestly claim, and the predicate treats nil as "do not warn": a
    /// confirmation we cannot justify is worse than none, because the first
    /// false one teaches people to dismiss the true ones.
    private(set) var draftStartedAt: String?

    func onTextChange(_ value: String) {
        text = value
        if value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            draftStartedAt = nil
        } else if draftStartedAt == nil {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            draftStartedAt = formatter.string(from: Date())
        }
        queueDraftSave()
    }

    private func queueDraftSave() {
        saveTask?.cancel()
        saveTask = Task {
            try? await Task.sleep(for: .milliseconds(400))
            if Task.isCancelled { return }
            if text.isBlank {
                drafts.clear(draftKey)
            } else {
                drafts.saveMode(draftKey, mode: mode)
                drafts.save(draftKey, text: text)
                drafts.saveMentions(draftKey, mentions: picked)
            }
        }
    }

    /// Clear immediately on send — fast by feel; the queued row is the UI.
    func clearForSend() {
        text = ""
        // #408: the next draft is a new one, and its warning must be judged
        // against when IT began, not against a moment two sends ago.
        draftStartedAt = nil
        photos = []
        files = []
        picked = []
        workPhase = nil
        saveTask?.cancel()
        drafts.clear(draftKey)
    }

    /// Failed send: put the draft back exactly as it was.
    func restore(
        body: String,
        photos: [StagedPhoto],
        files: [StagedFile],
        picked: [PickedMention] = []
    ) {
        text = body
        self.photos = photos
        self.files = files
        self.picked = picked
        queueDraftSave()
    }
}

/// The messages-style composer pill: text and note actions, auto-grow field
/// (1→6 lines then internal scroll), `/` opens saved replies, photo attach
/// (≤3, transcoded ≤1 MB), note files (≤10 × 25 MB), passive segment meter,
/// merge-field live preview. `banner` replaces text mode with an explanatory
/// card — notes stay available; `noteOnly` is the viewer_level='note' gate.
/// `readOnly` (#315) is the stronger one: a view-only observer may do NEITHER,
/// so the card is all there is. Leaving the note box under it would offer a
/// write the API refuses, and the worst version of that is somebody believing
/// they left a note.
/// #408: everything the send boundary needs to spot a colliding reply.
///
/// ONE parameter rather than three, deliberately. `ThreadComposerView` already
/// takes seven closures, and the Swift type checker has given up on this
/// view's call site before — "failed to produce diagnostic for expression",
/// which is the checker running out of budget rather than a real error. Adding
/// three more arguments is exactly the shape that tipped it. Grouping them
/// costs one struct and keeps the call site the size it was.
struct DuplicateReplyContext {
    /// The newest outbound in this thread. Nil never warns.
    let lastOutbound: Message?
    /// Resolves the sender to a display name — "Sam replied" is a fact
    /// somebody can act on, "someone replied" is not.
    let memberName: @Sendable (String) -> String?
    let meUserId: String
}

/// The words between their buttons while they fit on one line, and over them, as wide
/// as the box, once they need more. Its three parts: the buttons before, the words, the
/// buttons after.
private struct WritingRow: Layout {
    let line: CGFloat
    private let gap: CGFloat = 4

    private struct Parts {
        let left: CGSize
        let right: CGSize
        let text: CGSize
        let isOver: Bool
    }

    private func measure(_ width: CGFloat, _ subviews: Subviews) -> Parts {
        let left = subviews[0].sizeThatFits(.unspecified)
        let right = subviews[2].sizeThatFits(.unspecified)
        let beside = max(0, width - left.width - right.width - gap * 2)
        let short = subviews[1].sizeThatFits(ProposedViewSize(width: beside, height: nil))
        // Its padding above and below is less than one line.
        guard short.height > line * 2.5 else {
            return Parts(left: left, right: right, text: CGSize(width: beside, height: short.height), isOver: false)
        }
        let wide = max(0, width - 16)
        let text = subviews[1].sizeThatFits(ProposedViewSize(width: wide, height: nil))
        return Parts(left: left, right: right, text: CGSize(width: wide, height: text.height), isOver: true)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions().width
        let parts = measure(width, subviews)
        let buttons = max(parts.left.height, parts.right.height)
        return CGSize(
            width: width,
            height: parts.isOver ? parts.text.height + buttons : max(parts.text.height, buttons)
        )
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        let parts = measure(bounds.width, subviews)
        subviews[0].place(at: CGPoint(x: bounds.minX, y: bounds.maxY), anchor: .bottomLeading, proposal: .unspecified)
        subviews[1].place(
            at: CGPoint(
                x: bounds.minX + (parts.isOver ? 8 : parts.left.width + gap),
                y: parts.isOver ? bounds.minY : bounds.maxY - parts.text.height
            ),
            proposal: ProposedViewSize(parts.text)
        )
        subviews[2].place(at: CGPoint(x: bounds.maxX, y: bounds.maxY), anchor: .bottomTrailing, proposal: .unspecified)
    }
}

@MainActor
struct ThreadComposerView: View {
    @Bindable var state: ComposerState
    let noteOnly: Bool
    /// #315: view-only — no text box and no note box, just the reason.
    var readOnly: Bool = false
    /// False for somebody who works alone, so a note is for themselves.
    var hasTeammates = true
    let banner: ComposerBanner?
    let contactName: String?
    let businessName: String?
    /// #274: the contact's service address, for {address} in the preview.
    var contactAddress: String?
    /// #274: the signed-in member, for {my_name}.
    var senderName: String?
    /// #274: this conversation's number in E.164, for {our_number}.
    var ourNumberE164: String?
    let loadTemplates: @MainActor () async throws -> [Template]
    /// #475: the body, the photos, the saved reply it came from (if any),
    /// and whether the words changed after it was inserted (#274).
    let onSendText: @MainActor (String, [StagedPhoto], String?, Bool) -> Bool
    let onSaveNote: @MainActor (String, [StagedFile], [String], String?) -> Void
    /// Who may be named on a note here. Nil withholds mentions entirely rather
    /// than opening a picker with nothing behind it.
    var loadMentionableMembers: (@MainActor () async -> [MentionableMember])?
    let onNotice: @MainActor (String) -> Void
    /// #408: nil withholds the collision check entirely (a compose screen with
    /// no thread behind it has nothing to collide with).
    var duplicateReply: DuplicateReplyContext?
    /// Ask for AI-drafted replies. Nil hides the affordance entirely.
    var suggestReplies: (@MainActor (String) async -> ReplySuggestions)?
    /// #431: report what happened to one of Lou's drafts — sent as written, sent
    /// after changes, or shown and not used. Enum only; the draft's words never
    /// leave the device for this. Nil skips the measurement (a screen with no
    /// company context behind it), never the send.
    var reportAiOutcome: (@MainActor (String, String) -> Void)?
    var bannerFix: BannerFix?
    var bannerActions: [BannerAction] = []
    /// #253: report THIS failure. Nil withholds the offer entirely.
    var onReportBanner: (@MainActor (ComposerBanner) -> Void)?
    /// #302: called on each keystroke of a REPLY so teammates on this thread
    /// see somebody is answering. Throttled by the caller — the keystroke rate
    /// is not the broadcast rate. Notes deliberately do not signal: a note goes
    /// to the crew, and nobody is racing to answer the customer with it.
    var onTyping: (@MainActor () -> Void)?
    /// Identifies this thread AT ITS CURRENT POINT, so drafts already paid for
    /// are reused until a message in either direction retires them. Nil skips
    /// the cache entirely (a compose screen with no thread behind it yet).
    var draftCacheKey: String?
    /// #225: what time it is where the customer is. Nil, or a daytime clock,
    /// shows nothing — the line exists only for the hour that would change
    /// what somebody does, and a clock on screen all day is furniture.
    var destinationClock: DestinationClock?
    /// #507: dictate a wrap-up after a call and get the words back to check and
    /// post as a note. Nil hides the affordance entirely (a compose screen with
    /// no conversation behind it has nothing to post a note to, and a member
    /// without note level on the number would be refused by the API).
    ///
    /// DECLARED LAST on purpose. A SwiftUI view's memberwise initialiser takes
    /// its arguments in declaration order, so the newest optional going at the
    /// end is the one shape that cannot reorder an existing call site.
    var wrapUp: WrapUpDictationContext?

    /// #233: queue this text for `sendAtISO` instead of sending it now.
    ///
    /// Returns what the API said, because a quiet-hours 409 is a QUESTION
    /// rather than a failure — the composer asks and retries with the flag,
    /// which is #225 ask 2 (warned, never blocked). Nil hides the affordance
    /// entirely: a screen with no conversation behind it has nothing to
    /// schedule against, and an affordance that only ever fails is worse than
    /// no affordance.
    ///
    /// Declared after ``wrapUp`` for the same memberwise-init reason it gives.
    var onScheduleSend: (@MainActor (String, [OutboundMedia], String, Bool) async -> ScheduleOutcome)?

    /// #690: find a task, contact or conversation to point a NOTE at when the
    /// member types `#`. Nil withholds it. It is only ever asked on a note: a
    /// text to a customer never reads `#` as anything but a `#`
    /// (`composerOpensReferencePicker`).
    ///
    /// Declared after `onScheduleSend` for the memberwise-init reason it gives.
    var searchReferences: (@MainActor (String) async -> [ReferencePick])?
    var onNewQuote: (@MainActor () -> Void)?
    /// Opens the payment form. Nil where nobody here can ask.
    var onAskForPayment: (@MainActor () -> Void)?
    /// Opens the contact, where a wrong guess at their timezone is corrected.
    var onSetTheirTimezone: (@MainActor () -> Void)?

    /// #294: the staged photo open in the markup editor, with its decoded bitmap.
    @State private var markingUp: (file: StagedFile, image: UIImage)?
    @State private var templatePickerOpen = false
    @State private var mentionPickerOpen = false
    @State private var referencePickerOpen = false
    /// #475: which saved reply is in the box, and what it said on arrival.
    ///
    /// Compared at SEND time rather than tracked per keystroke: the question
    /// #274 asks is "did this go out different from the template", and
    /// somebody who types a word and deletes it did not edit anything.
    @State private var templateUse: (id: String, body: String)?
    // Drafts live only while the composer is looking at this thread: they are a
    // momentary offer, never cached state.
    @State private var suggestions: [String] = []
    // Reported with the drafts: Lou was never told what this business does.
    // Held for the life of the composer rather than re-fetched, since it only
    // changes when someone writes the line.
    @State private var businessUnknown = false
    /// #408: the pause before landing on top of a colleague's answer.
    @State private var confirmCollision = false
    // #233 send later. All three surfaces are owned HERE rather than by the
    // caller, because the words being scheduled live in this box: a 409 has to
    // leave the draft where it is so the second attempt still has something to
    // send.
    @State private var sendLaterOpen = false
    @State private var pickTimeOpen = false
    /// The instant awaiting a quiet-hours answer. Nil means nothing is asked.
    @State private var quietConfirmFor: ScheduleQuietHoursConfirmation?
    @State private var suggesting = false
    /// #431: which of Lou's drafts (if any) was taken into the composer, and
    /// whether any were shown at all. Kept so the outcome can be judged at the
    /// moment of sending — the only moment that says whether it was useful.
    @State private var pickedSuggestion: String?
    @State private var suggestionsWereShown = false
    @State private var photosPickerOpen = false
    @State private var cameraOpen = false
    @State private var fileImporterOpen = false
    @State private var photoSelection: [PhotosPickerItem] = []
    /// #507: what the dictation is doing, and for how long.
    ///
    /// Held as plain view state rather than read off the recorder, which owns
    /// only what SwiftUI cannot (the live AVAudioRecorder and its file). Two
    /// owners of one truth is how a button ends up drawn as recording after the
    /// recorder has stopped.
    @State private var wrapUpPhase = WrapUpPhase.idle
    @State private var wrapUpSeconds = 0
    /// Created on the first press rather than with the view: most threads are
    /// opened, read and left without anyone dictating anything, and an audio
    /// object built for every one of them is a cost with no reader. Mirrors how
    /// ThreadView builds its controller.
    @State private var wrapUpRecorder: WrapUpRecorder?
    @State private var wrapUpTicker: Task<Void, Never>?

    @Environment(\.appLocale) private var appLocale

    /// #228 — this view's own words, in the reader's language.
    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var textBlocked: Bool { noteOnly || banner != nil }

    private var isNote: Bool { textBlocked || state.mode == .note }

    private var canSend: Bool {
        if isNote {
            return state.preparingVideo == nil && (!state.text.isBlank || !state.files.isEmpty)
        }
        return !state.text.isBlank || !state.photos.isEmpty
    }

    /// #253: the report closure for one banner, built OUTSIDE the ViewBuilder.
    ///
    /// Two reasons it is a method rather than an inline `.map { … }`. A
    /// @MainActor function type is implicitly @Sendable and inference through
    /// `Optional.map` does not carry that contextual type into the closure
    /// literal — the same trap ThreadView documents on `onScheduleSend`. And a
    /// `var` plus an `if` inside a ViewBuilder block is not a view, so the
    /// obvious local-variable spelling does not compile at all.
    private func reporter(for banner: ComposerBanner) -> (@MainActor () -> Void)? {
        guard let onReportBanner else { return nil }
        return { onReportBanner(banner) }
    }

    var body: some View {
        VStack(spacing: 0) {
            if let banner, !banner.isInHeader {
                ComposerBannerCard(
                    banner: banner,
                    fix: bannerFix,
                    actions: bannerActions,
                    onReport: reporter(for: banner)
                )
            }

            if !readOnly {
                composerBody
            }
        }
        .onChange(of: textBlocked, initial: true) { _, blocked in
            if blocked { state.mode = .note }
        }
    }

    @ViewBuilder
    private var composerBody: some View {
        VStack(spacing: 0) {
            if !isNote, !suggestions.isEmpty || suggesting {
                replySuggestionsRow
            }

            writingArea
        }
        // #408: two techs answering the same customer thirty seconds apart is
        // the exact confusion a shared inbox exists to eliminate, and the
        // product creates the race on purpose — an unassigned inbound notifies
        // everyone, which is right for "never miss a lead". So this is a pause
        // at the moment the mistake becomes irreversible, not a lock.
        .confirmDialog(
            t("thread.collisionTitle"),
            isPresented: $confirmCollision,
            message: collisionMessage,
            confirmLabel: t("thread.sendAnyway"),
            cancelLabel: t("thread.letMeLook"),
            tone: .standard
        ) {
            submit()
        }
        .photosPicker(
            isPresented: $photosPickerOpen,
            selection: $photoSelection,
            maxSelectionCount: max(1, isNote ? maxNoteFiles - state.files.count : maxPhotos - state.photos.count),
            matching: isNote ? .any(of: [.images, .videos]) : .images
        )
        .onChange(of: photoSelection) { _, items in
            guard !items.isEmpty else { return }
            photoSelection = []
            if isNote {
                stageForNote(items, isVideo: { isVideoPick($0.supportedContentTypes) }, with: stageNotePick)
            } else {
                ingestPhotos(items)
            }
        }
        .fullScreenCover(isPresented: $cameraOpen) {
            AttachmentCamera(onVideo: isNote ? { video in
                cameraOpen = false
                stageForNote([video], isVideo: { _ in true }, with: stageNoteVideo)
            } : nil, onCapture: { data in
                cameraOpen = false
                guard let data else {
                    onNotice(t("thread.photoReadFailed"))
                    return
                }
                if isNote {
                    stageForNote([data], isVideo: { _ in false }) { data, locale in
                        await Task.detached { stageNotePhoto(data: data, locale: locale) }.value
                    }
                } else {
                    Task { await stagePhoto(data) }
                }
            }, onCancel: { cameraOpen = false })
            .ignoresSafeArea()
        }
        // ONE importer for both modes: a note and a text are never composed at
        // the same time, and two .fileImporter modifiers on one view race each
        // other's presentation.
        .fileImporter(
            isPresented: $fileImporterOpen,
            allowedContentTypes: isNote ? [.item] : mmsImporterContentTypes,
            allowsMultipleSelection: true
        ) { result in
            if isNote {
                guard case .success(let urls) = result else { return }
                stageForNote(urls, isVideo: isVideoFile, with: stageNotePickedFile)
            } else {
                stageMedia(result)
            }
        }
        // #294 — the marks are burned into the staged bytes and the file is
        // replaced, so what uploads is an ordinary note attachment. D28 keeps two
        // doors, and this does not add a third.
        .sheet(
            isPresented: Binding(
                get: { markingUp != nil },
                set: { if !$0 { markingUp = nil } }
            )
        ) {
            if let open = markingUp {
                PhotoMarkupSheet(
                    image: open.image,
                    onDone: { data in
                        markingUp = nil
                        // Keeping the unmarked original beats losing the photo: an
                        // arrow that did not save is annoying, a missing picture is
                        // not acceptable.
                        guard let replacement = stageMarkedUpPhoto(open.file, data: data)
                        else { return }
                        if let index = state.files.firstIndex(where: {
                            $0.id == open.file.id
                        }) {
                            state.files[index] = replacement
                        }
                    },
                    onCancel: { markingUp = nil }
                )
            }
        }
        .sheet(isPresented: $templatePickerOpen) {
            TemplatePickerSheet(loadTemplates: loadTemplates) { body, templateId in
                templatePickerOpen = false
                insertTemplate(body, templateId)
            }
        }
        .sheet(isPresented: $mentionPickerOpen) {
            if let load = loadMentionableMembers {
                MentionPickerSheet(load: load) { member in
                    mentionPickerOpen = false
                    insertMention(member)
                }
            }
        }
        // #233: presets and picker are one flow — choosing "Pick a time…"
        // dismisses the sheet and opens the picker, so a person is never
        // looking at both. Two `.sheet` modifiers rather than one branching
        // presentation, because SwiftUI cannot swap a sheet's content while it
        // is on screen without dropping the transition.
        .modifier(SendLaterFlow(
            clock: destinationClock,
            choosing: $sendLaterOpen,
            picking: $pickTimeOpen,
            quiet: $quietConfirmFor,
            onSchedule: { at, confirmed in scheduleFor(at, quietHoursConfirmed: confirmed) }
        ))
        // #507: a recording must not outlive the composer that started it.
        .onDisappear { cancelWrapUp() }
        // Leaving note mode mid-hold. The mic control and the "we are
        // listening" line both live inside the note branch, so switching to
        // Text takes away the only stop button AND the only thing on screen
        // saying a recording is running — an open microphone with nothing to
        // show for it, which is the one impression this feature cannot give.
        .onChange(of: isNote) { _, nowNote in
            if !nowNote, wrapUpPhase != .idle {
                cancelWrapUp()
            }
        }
    }

    /// The whole area turns yellow, so a note is never mistaken for a text (D245).
    private var writingArea: some View {
        VStack(spacing: 0) {
            if isNote { noteHeading }

            // #225: over what is being written, once there is something to send. Never over a
            // note: it has no recipient to wake up.
            if !isNote, canSend, let line = theirTimeLine(destinationClock, locale: appLocale) {
                theirNight(line)
            }

            if !isNote, !state.photos.isEmpty {
                PhotoChipsRow(photos: state.photos) { id in
                    state.photos.removeAll { $0.id == id }
                }
            }
            if isNote, !state.files.isEmpty {
                FileChipsRow(
                    files: state.files,
                    onRemove: { id in
                        if let file = state.files.first(where: { $0.id == id }) {
                            Task.detached { discardStagedFile(file) }
                        }
                        state.files.removeAll { $0.id == id }
                    },
                    onMarkUp: { id in
                        guard let file = state.files.first(where: { $0.id == id }),
                              let data = readStagedFile(file),
                              let decoded = UIImage(data: data)
                        else { return }
                        // A photo the phone cannot decode is a photo it cannot mark
                        // up: opening an empty canvas would look broken.
                        markingUp = (file, decoded)
                    }
                )
                // #294: only once there are photos to describe. A before/after choice
                // on a text-only note is noise on the most common thing anybody does
                // in this composer.
                if state.files.contains(where: { $0.contentType.hasPrefix("image/") }) {
                    WorkPhaseRow(value: state.workPhase) { next in
                        state.workPhase = next
                    }
                }
            }

            if isNote, let work = state.preparingVideo {
                PreparingVideoChip {
                    work.cancel()
                    state.preparingVideo = nil
                }
                .padding(.leading, 16)
            }

            // #507: above the pill, where the drafts strip sits in text mode.
            // Only while something is actually happening — a control that
            // announces itself when idle is furniture.
            if isNote, wrapUpPhase != .idle {
                wrapUpStatusLine
            }

            composerPill
                .referencePickerSheet(
                    isPresented: $referencePickerOpen,
                    search: { query in await findReferences(query) }
                ) { pick in
                    state.onTextChange(insertingReference(into: state.text, insert: pick.insertText))
                }

            if !isNote {
                ComposerHints(
                    text: state.text,
                    hasMedia: !state.photos.isEmpty,
                    contactName: contactName,
                    businessName: businessName,
                    contactAddress: contactAddress,
                    senderName: senderName,
                    ourNumberE164: ourNumberE164
                )
            }
        }
        .background(isNote ? BrandColor.note : Color.clear)
        .animation(.easeInOut(duration: 0.24), value: isNote)
    }

    private var noteHeading: some View {
        HStack(spacing: 8) {
            Text(t(hasTeammates ? "thread.noteHeading" : "thread.noteHeadingAlone"))
                .font(.golos(13, weight: .semibold))
                .frame(maxWidth: .infinity, alignment: .leading)
            if !textBlocked {
                Button {
                    Haptics.tap()
                    state.mode = .text
                } label: {
                    Image(systemName: "xmark")
                        .font(.scaled(IconSize.standard, weight: .medium, inside: 44))
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("thread.backToTexting"))
            }
        }
        .foregroundStyle(BrandColor.noteInk)
        .frame(minHeight: 44)
        .padding(.leading, 20)
        .padding(.trailing, 12)
    }

    /// Write the chosen teammate into the draft and remember WHICH teammate,
    /// so two people sharing a display name stay distinguishable at send time.
    private func insertMention(_ member: MentionableMember) {
        let name = member.display_name.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = name.isEmpty ? t("thread.teammate") : name
        let next = MentionLogic.insertMention(
            text: state.text,
            caret: state.text.count,
            name: label
        )
        state.onTextChange(next.text)
        state.addMention(PickedMention(userId: member.user_id, name: label))
    }

    /// Ask for drafts, sending whatever is typed so far so the server finishes
    /// the sentence rather than talking past it. Silence after a tap reads as
    /// broken, so an empty result says so out loud.
    private func askForSuggestions() {
        // Already drafted for this thread, and nothing has happened since: show
        // what Lou wrote rather than paying for the same answer twice.
        if let draftCacheKey, let cached = DraftSuggestionsCache.read(draftCacheKey) {
            suggestions = cached
            // #431: shown but not taken. A send from here counts as discarded.
            suggestionsWereShown = true
            return
        }
        guard let ask = suggestReplies, !suggesting else { return }
        suggesting = true
        suggestions = []
        Task {
            let drafted = await ask(state.text)
            suggesting = false
            if drafted.suggestions.isEmpty {
                onNotice(replyDraftMessage(drafted.reason, locale: appLocale))
            } else {
                suggestions = drafted.suggestions
                businessUnknown = drafted.business_unknown
                suggestionsWereShown = true
                if let draftCacheKey {
                    DraftSuggestionsCache.write(draftCacheKey, suggestions: drafted.suggestions)
                }
            }
        }
    }

    private func theirNight(_ line: String) -> some View {
        BesideOrUnder(spacing: 12, lineSpacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "moon")
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
                theirTime(line)
                    .font(.golos(13))
            }
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            if onScheduleSend != nil {
                Button(t("thread.sendAtTime", ["time": TimestampFormat.compactWallHour(ScheduledSend.presetHour, locale: appLocale)])) {
                    if let morning = nextMorning(in: destinationZone(destinationClock)) { scheduleFor(morning) }
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(!canScheduleLater)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
    }

    @ViewBuilder
    private func theirTime(_ line: String) -> some View {
        if let onSetTheirTimezone, destinationClock?.rung == "company" {
            Button(action: onSetTheirTimezone) {
                Text("\(line) \(Text(t("thread.setTheirTimezone")).underline())")
                    .multilineTextAlignment(.leading)
            }
            .buttonStyle(.plain)
        } else {
            Text(line)
        }
    }

    /// AI-drafted replies above the pill. Tapping one loads it into the composer
    /// to read and edit. NOTHING here sends — the person still presses send,
    /// every time, which is the whole safety model of the feature.
    private var replySuggestionsRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 5) {
                AiOrb(state: suggesting ? .thinking : .done, size: 14)
                Text(suggesting ? t("thread.drafting") : t("thread.lousDrafts"))
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
                Spacer()
                if !suggesting {
                    // No re-ask. Every ask is a real AI call, and re-rolling
                    // until a draft reads nicely is what turns a bounded
                    // per-message cost into an unbounded one, for an answer
                    // that is a starting point you edit anyway. The next set
                    // comes when the thread moves.
                    Button(t("thread.dismiss")) {
                        suggestions = []
                        // #431: closed the strip without taking one. Reported
                        // now rather than deferred to a send that may never come.
                        if suggestionsWereShown {
                            suggestionsWereShown = false
                            reportAiOutcome?(
                                AiOutcome.featureSuggestReply,
                                AiOutcome.discarded
                            )
                        }
                    }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .padding(.leading, 12)
                }
            }
            // Three placeholders while drafting, because three is what comes
            // back: the strip keeps its shape instead of jumping when they land.
            if suggesting {
                ForEach(0..<3, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(BrandColor.inset)
                        .frame(height: 38)
                }
            }
            ForEach(suggestions, id: \.self) { suggestion in
                Button {
                    // `text` is private(set); onTextChange is the writer (it
                    // also queues the draft save, which a raw assignment skips).
                    state.onTextChange(suggestion)
                    suggestions = []
                    // #431: taken into the composer. Whether it was CHANGED is
                    // decided at send time by comparing with what goes out.
                    pickedSuggestion = suggestion
                    suggestionsWereShown = false
                } label: {
                    Text(suggestion)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .fill(BrandColor.paper)
                        )
                        .edge(RoundedRectangle(cornerRadius: 14, style: .continuous), BrandColor.insetDeep)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            // Offered here rather than only in Settings, because this is the
            // moment the gap is felt: the drafts are on screen and vaguer than
            // they need to be. The setting exists either way; almost nobody
            // goes looking.
            if !suggesting, businessUnknown {
                LinkButton(t("thread.louNeedsBusiness")) {
                    AppRouter.shared.openSettingsSection = .ai
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
    }

    /// How tall a line of what they write is, at their text size.
    @ScaledMetric private var textLine: CGFloat = 20

    private var composerPill: some View {
        WritingRow(line: textLine) {
            HStack(spacing: 4) {
                if !isNote {
                    Menu {
                        attachmentSourceActions.disabled(state.photos.count >= maxPhotos)
                        Button {
                            state.mode = .note
                        } label: {
                            Label(t(hasTeammates ? "thread.noteForTheCrew" : "thread.noteToYourself"), systemImage: "note.text")
                        }
                        Button {
                            templatePickerOpen = true
                        } label: {
                            Label(t("thread.savedReply"), systemImage: "text.badge.plus")
                        }
                        if let onNewQuote {
                            Button(action: onNewQuote) {
                                Label(t("quotes.newQuote"), systemImage: "doc.text")
                            }
                        }
                        if let onAskForPayment {
                            Button(action: onAskForPayment) {
                                Label(t("payments.recordAction"), systemImage: "banknote")
                            }
                        }
                    } label: {
                        Image(systemName: "plus")
                            .font(.scaled(IconSize.standard, weight: .medium, inside: 44))
                            .foregroundStyle(BrandColor.muted500)
                            .iconRoom(44)
                    }
                    .accessibilityLabel(t("thread.addToMessage"))

                    // Lou sits in the pill, not inside the overflow: asking for a
                    // draft was two taps and a menu, which is more work than
                    // typing the reply.
                    if suggestReplies != nil {
                        Button {
                            askForSuggestions()
                        } label: {
                            AiOrb(state: suggesting ? .thinking : .idle, size: 20)
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.plain)
                        .disabled(suggesting)
                        .accessibilityLabel(
                            state.text.isBlank
                                ? t("thread.draftWithLou")
                                : t("thread.finishWithLou")
                        )
                    }
                } else {
                    Menu {
                        attachmentSourceActions.disabled(state.files.count >= maxNoteFiles)
                    } label: {
                        Image(systemName: "paperclip")
                            .font(.scaled(IconSize.standard, weight: .medium, inside: 44))
                            .foregroundStyle(BrandColor.noteInk)
                            .iconRoom(44)
                    }
                    .disabled(state.files.count >= maxNoteFiles)
                    .accessibilityLabel(t("thread.attachFilesToNote"))

                    // #507: in the pill beside the paperclip rather than behind a
                    // menu, for the same reason Lou's orb is in text mode — this is
                    // used in the thirty seconds after hanging up, and two taps and
                    // a menu is more work than typing the sentence.
                    if wrapUp != nil {
                        wrapUpButton
                    }
                }
            }

            TextField(
                isNote ? t("thread.notePlaceholder") : t("thread.textPlaceholder"),
                text: Binding(
                    get: { state.text },
                    set: { handleTextChange($0) }
                ),
                axis: .vertical
            )
            .lineLimit(1 ... 6)
            .font(.golos(16))
            .padding(.vertical, 8)

            HStack(spacing: 4) {
                // #233: send later, as a visible control beside Send rather than a
                // long-press on it. It appears only when there are words to
                // schedule and hides again the moment the box is empty, so it is
                // never furniture; Send keeps the filled circle and stays the
                // single primary. *Applying: Zen of Clarity & Relationship
                // Strength.*
                if canScheduleLater {
                    Button {
                        sendLaterOpen = true
                    } label: {
                        Image(systemName: "clock")
                            .font(.scaled(IconSize.standard))
                            .foregroundStyle(BrandColor.muted500)
                            .iconRoom(34)
                    }
                    .accessibilityLabel(t("thread.sendLater"))
                }

                Button {
                    requestSend()
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.scaled(IconSize.standard, weight: .semibold))
                        .foregroundStyle(
                            canSend
                                ? (isNote ? BrandColor.note : BrandColor.onLime)
                                : BrandColor.muted500
                        )
                        .iconRoom(34)
                        .background(
                            Circle().fill(
                                canSend
                                    ? (isNote ? BrandColor.noteInk : BrandColor.lime)
                                    : BrandColor.insetDeep
                            )
                        )
                }
                .disabled(!canSend)
                .accessibilityLabel(isNote ? t("thread.saveNote") : t("thread.sendMessage"))
                .padding(.vertical, 3)
            }
        }
        .padding(.horizontal, 6)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(isNote ? BrandColor.noteField : BrandColor.paper)
                .edge(
                    RoundedRectangle(cornerRadius: 24, style: .continuous),
                    isNote ? BrandColor.noteInk.opacity(0.3) : BrandColor.insetDeep
                )
        )
        .padding(.horizontal, 12)
        .padding(.top, isNote ? 0 : 8)
        .padding(.bottom, 8)
    }

    // MARK: - #507 wrap-up dictation

    /// Hold to dictate a wrap-up.
    ///
    /// PRESS-AND-HOLD, NOT A LATCH, and that is the design rather than a
    /// styling choice. D117 makes "when is this listening?" the question the
    /// whole feature has to answer, and a finger on a button is the plainest
    /// answer there is: it hears the member for exactly as long as they hold
    /// it, and it is physically impossible for it to be doing so while the
    /// phone is in a pocket. A latched recorder would need a second story about
    /// when it stops.
    ///
    /// Note mode only, for the same reason. A wrap-up becomes an internal note
    /// — never a text — so the control does not exist on the side of the
    /// composer that reaches a customer.
    private var wrapUpButton: some View {
        let recording = wrapUpPhase == .recording
        return Group {
            if wrapUpPhase == .transcribing {
                // Lou wears one mark everywhere it appears (AiOrb.swift).
                AiOrb(state: .thinking, size: 20)
            } else {
                Image(systemName: recording ? "mic.fill" : "mic")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .foregroundStyle(recording ? BrandColor.destructive : BrandColor.noteInk)
            }
        }
        // The paperclip's frame, so the two controls sit on one baseline
        // without a spacing decision being made by eye.
        .iconRoom(36)
        .contentShape(Circle())
        // `minimumDuration` is a ceiling nobody can reach, and that is the
        // whole trick. `onPressingChanged` reports false the moment the long
        // press SUCCEEDS — not when the finger lifts — so an ordinary 0.5s
        // duration would stop the recording half a second in. A duration no
        // press outlives means the gesture never succeeds, `perform` never
        // runs, and `pressing` tracks the finger exactly. A plain large number
        // rather than `.infinity` so nothing downstream does arithmetic on it.
        //
        // The ticker's 120s auto-stop is the backstop for the other direction:
        // if a release is ever swallowed, recording still ends and still sends.
        .onLongPressGesture(minimumDuration: 600, maximumDistance: 44) {
            // Unreachable by design — see above.
        } onPressingChanged: { pressing in
            if pressing {
                beginWrapUp()
            } else {
                finishWrapUp()
            }
        }
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(t("thread.holdToDictateWrapUp"))
        .accessibilityHint(t("thread.wrapUpHint"))
    }

    /// What is happening, while it is happening.
    ///
    /// A recording control with no elapsed feedback is the one that produces a
    /// two-minute file — the member cannot tell a held button from a stuck one.
    /// The countdown appears only in the last stretch, the same rule the
    /// destination clock above follows: a number on screen the whole time is
    /// furniture, and this one exists for the moment it changes what somebody
    /// does.
    private var wrapUpStatusLine: some View {
        let remaining = max(0, WrapUpLimits.maxSeconds - wrapUpSeconds)
        let transcribing = wrapUpPhase == .transcribing
        let label: String
        if transcribing {
            label = t("thread.wrapUpTranscribing")
        } else if remaining <= 15 {
            label = t("thread.wrapUpGoAheadLeft", ["seconds": String(remaining)])
        } else {
            label = t("thread.wrapUpGoAhead")
        }
        return HStack(spacing: 5) {
            AiOrb(state: transcribing ? .thinking : .working, size: 12)
            Text(label)
                .font(.golos(11))
                .foregroundStyle(BrandColor.muted600)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
    }

    /// Press-down: permission, then the call check, then record.
    ///
    /// Both refusals are one plain sentence on the existing notice surface and
    /// nothing else — the member is left in the composer with a keyboard, which
    /// is the whole failure posture of this feature.
    private func beginWrapUp() {
        guard let wrapUp, wrapUpPhase == .idle else { return }
        let recorder = wrapUpRecorder ?? WrapUpRecorder()
        wrapUpRecorder = recorder

        switch recorder.micPermission {
        case .granted:
            break
        case .denied:
            onNotice(WrapUpStartRefusal.micDenied.localizedMessage(appLocale))
            return
        case .unasked:
            // Asked at the point of use. The answer cannot rescue THIS press —
            // the system sheet was up while they were talking — so the honest
            // reply is "say it again", never a silently empty note.
            Task {
                let granted = await recorder.requestMic()
                onNotice(
                    granted
                        ? WrapUpStartRefusal.micJustGranted.localizedMessage(appLocale)
                        : WrapUpStartRefusal.micDenied.localizedMessage(appLocale)
                )
            }
            return
        }

        // D117: the one arrangement that could pick up the customer through the
        // earpiece. Checked at press time rather than baked into a disabled
        // state, because a member can dismiss the in-call screen and land back
        // here with the call still up.
        if let refusal = recorder.start(callInProgress: wrapUp.callInProgress()) {
            onNotice(refusal.localizedMessage(appLocale))
            return
        }
        wrapUpSeconds = 0
        wrapUpPhase = .recording
        wrapUpTicker?.cancel()
        // Counts in a LOCAL and publishes it, rather than reading the state
        // back and adding one. Cancellation is the only stop signal this loop
        // trusts — `finishWrapUp` cancels it on every path — so a counter that
        // never reads shared state cannot run away on a stale read.
        wrapUpTicker = Task {
            var elapsed = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                elapsed += 1
                wrapUpSeconds = elapsed
                // A stuck finger must not buy two minutes of pocket audio: stop
                // at the server's own ceiling and send what was actually said.
                if elapsed >= WrapUpLimits.maxSeconds {
                    finishWrapUp()
                    return
                }
            }
        }
    }

    /// Release: stop, upload the bytes, and put the words in the box.
    ///
    /// The transcript lands in the field the member already types in — not a
    /// sheet, and never straight onto the thread. They read it, fix whatever
    /// was misheard, and press send, which is the same note path a typed note
    /// takes. There is deliberately no second way to write a note.
    private func finishWrapUp() {
        guard wrapUpPhase == .recording else { return }
        wrapUpTicker?.cancel()
        wrapUpTicker = nil
        guard let wrapUp, let recorder = wrapUpRecorder else {
            wrapUpPhase = .idle
            wrapUpSeconds = 0
            return
        }
        // The recording is read and DELETED inside `finish()` — before the
        // upload, not after — so an upload that never happens still leaves no
        // audio on the device.
        guard let taken = recorder.finish() else {
            wrapUpPhase = .idle
            wrapUpSeconds = 0
            onNotice(t("thread.wrapUpTooShort"))
            return
        }
        wrapUpPhase = .transcribing
        Task {
            let outcome = await wrapUp.transcribe(taken.audio, taken.seconds)
            wrapUpPhase = .idle
            wrapUpSeconds = 0
            switch outcome {
            case .text(let words):
                // `state.text` is SHARED between the two modes, so a member who
                // tapped Text while this was in flight would have a private
                // wrap-up appear in the message addressed to the customer. Snap
                // back to Note before writing a single character.
                if state.mode != .note {
                    state.mode = .note
                }
                // Appended, never replacing: somebody who typed "call back re
                // permit" before dictating still has it. Parenthesised because
                // `||` inside a ternary is exactly the expression this file's
                // comments say has run the type checker out of budget.
                let current = state.text
                let spaced = (current.hasSuffix(" ") || current.hasSuffix("\n"))
                let joiner = spaced ? "" : " "
                // `onTextChange` rather than a raw assignment: it is the writer
                // that queues the draft save and starts the #408 draft clock.
                state.onTextChange(current.isBlank ? words : current + joiner + words)
            case .failed(let message):
                onNotice(message)
            }
        }
    }

    /// Leaving the thread mid-sentence throws the recording away rather than
    /// leaving a file behind for a view that no longer exists.
    private func cancelWrapUp() {
        wrapUpTicker?.cancel()
        wrapUpTicker = nil
        wrapUpRecorder?.discard()
        if wrapUpPhase == .recording {
            wrapUpPhase = .idle
            wrapUpSeconds = 0
        }
    }

    private func handleTextChange(_ value: String) {
        // "/" in an empty text draft opens saved replies instead.
        if !isNote, state.text.isEmpty, value == "/" {
            templatePickerOpen = true
        } else {
            let previous = state.text
            state.onTextChange(value)
            if !isNote, !value.isEmpty { onTyping?() }
            // "@" at the start of a note or after a space names a teammate.
            // Mid-word it belongs to an email address or a rate like
            // "2 hrs @ $95", so the picker stays shut and the character is
            // always kept. Guarded to a single appended character so a stale
            // "@" already at the end cannot re-open it on an unrelated edit.
            if isNote,
                loadMentionableMembers != nil,
                value.count == previous.count + 1,
                value.hasPrefix(previous),
                MentionLogic.isMentionTrigger(text: value, caret: value.count)
            {
                mentionPickerOpen = true
            }
            // "#" in a note points at a task, a contact or a conversation. The
            // rule is a function so a test can show a text never opens it.
            if composerOpensReferencePicker(
                isNote: isNote,
                enabled: searchReferences != nil,
                previous: previous,
                value: value
            ) {
                referencePickerOpen = true
            }
            // Drafts were written for what was typed a moment ago; once that
            // changes they are stale, so they go rather than sit there
            // offering to overwrite newer words.
            if !suggestions.isEmpty { suggestions = [] }
        }
    }

    private func findReferences(_ query: String) async -> [ReferencePick] {
        guard let searchReferences else { return [] }
        return await searchReferences(query)
    }

    private func insertTemplate(_ body: String, _ templateId: String) {
        let current = state.text
        let next = current.isEmpty
            ? body
            : current + (current.hasSuffix(" ") ? "" : " ") + body
        // #475: what the box holds AFTER the insert, so an append onto existing
        // words is not later read as an edit of the template.
        templateUse = (id: templateId, body: next)
        state.onTextChange(next)
    }

    /// #408: the send boundary. A teammate answering this customer while the
    /// draft was being written is the one thing worth a pause here.
    ///
    /// A WARNING, NOT A BLOCK. A duplicate reply is genuinely better than no
    /// reply, and anything discouraging a tech from answering works against
    /// the five-minute window that decides the job. Notes skip it entirely —
    /// they reach no customer, so there is no collision to have.
    /// Bound to a plain property rather than built inline: this view's call
    /// site has run the Swift type checker out of budget before, and a string
    /// assembled inside the modifier chain is exactly the kind of expression
    /// that does it.
    private var collisionMessage: String {
        // Bound once rather than optional-chained at each use. `duplicateReply?
        // .memberName(id)` inside a flatMap yields String?? — one level deeper
        // than flatMap accepts — and the compiler's complaint about that is
        // considerably less obvious than this guard.
        guard let context = duplicateReply else { return "" }
        var name: String?
        if let sender = context.lastOutbound?.sent_by_user_id {
            name = context.memberName(sender)
        }
        var seconds = 0
        if let iso = context.lastOutbound?.created_at {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let parsed = formatter.date(from: iso)
                ?? ISO8601DateFormatter().date(from: iso)
            if let parsed {
                seconds = max(0, Int(Date().timeIntervalSince(parsed)))
            }
        }
        return duplicateReplyPrompt(who: name, secondsAgo: seconds, locale: appLocale)
            + t("thread.collisionAsk")
    }

    private func requestSend() {
        guard canSend else { return }
        // COMMITTED. Fired here rather than inside `submit()` so it also lands
        // on the path that stops to ask about a duplicate reply — the press was
        // still taken, and a silent button under a modal that has not appeared
        // yet is exactly when somebody presses twice.
        Haptics.confirm()
        let collision = duplicateReplyWarning(
            draftStartedAt: state.draftStartedAt,
            lastOutboundAt: duplicateReply?.lastOutbound?.created_at,
            lastOutboundByUserId: duplicateReply?.lastOutbound?.sent_by_user_id,
            meUserId: duplicateReply?.meUserId ?? ""
        )
        if !isNote, collision.warn {
            confirmCollision = true
            return
        }
        submit()
    }

    /// #233: is there anything to schedule, and anywhere to schedule it?
    ///
    /// A note never reaches a customer, so "later" is meaningless there.
    private var canScheduleLater: Bool {
        onScheduleSend != nil && !isNote && canSend
    }

    /// Queue what is in the box, and clear it exactly as a send would.
    ///
    /// The clear happens on SUCCESS only. The words have left the box and are
    /// somewhere the person can see them; a draft left behind would be sent
    /// twice by anybody who assumed otherwise, and a draft cleared on a refusal
    /// would be a message nobody can recover.
    private func scheduleFor(_ at: Date, quietHoursConfirmed: Bool = false) {
        guard let schedule = onScheduleSend else { return }
        let body = state.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let media = state.photos.map { $0.toOutboundMedia() }
        guard !body.isEmpty || !media.isEmpty else { return }
        let iso = ISO8601DateFormatter().string(from: at)
        Task {
            switch await schedule(body, media, iso, quietHoursConfirmed) {
            case .scheduled:
                quietConfirmFor = nil
                state.clearForSend()
                templateUse = nil
            case .needsQuietHoursConfirm(let localHour):
                quietConfirmFor = ScheduleQuietHoursConfirmation(sendAt: at, localHour: localHour)
            // The caller has already said what went wrong, in the API's own
            // words. A second sentence written here would either repeat it or
            // contradict it.
            case .failed:
                quietConfirmFor = nil
            }
        }
    }

    private func submit() {
        guard canSend else { return }
        let body = state.text.trimmingCharacters(in: .whitespacesAndNewlines)
        // #431: judge Lou's draft against what is actually being sent, before the
        // composer is cleared. Notes are excluded — a note reaches no customer, so
        // a draft was never in play. Cleared either way, so one draft can only ever
        // yield one outcome.
        if !isNote {
            let outcome = AiOutcome.forDraft(
                shown: pickedSuggestion != nil || suggestionsWereShown,
                picked: pickedSuggestion,
                sent: body
            )
            pickedSuggestion = nil
            suggestionsWereShown = false
            if let outcome {
                reportAiOutcome?(AiOutcome.featureSuggestReply, outcome)
            }
        }
        if isNote {
            let files = state.files
            let mentionIds = MentionLogic.resolveMentions(text: body, picked: state.picked)
            let phase = state.workPhase
            state.clearForSend()
            onSaveNote(body, files, mentionIds, phase)
        } else {
            let used = templateUse
            let edited = used.map { $0.body.trimmingCharacters(in: .whitespacesAndNewlines) != body } ?? false
            if onSendText(body, state.photos, used?.id, edited) {
                state.clearForSend()
                templateUse = nil
            }
        }
    }

    private var attachmentSourceActions: some View {
        AttachmentSourceActions(
            locale: appLocale,
            forNote: isNote,
            onCamera: { cameraOpen = true },
            onPhotos: { photosPickerOpen = true },
            onFiles: { fileImporterOpen = true }
        )
    }

    private func ingestPhotos(_ items: [PhotosPickerItem]) {
        Task {
            var trimmed = false
            for item in items {
                if state.photos.count >= maxPhotos {
                    trimmed = true
                    break
                }
                guard let data = try? await item.loadTransferable(type: Data.self) else {
                    onNotice(t("thread.photoReadFailed"))
                    continue
                }
                await stagePhoto(data)
            }
            if trimmed {
                onNotice(t("thread.attachLimitPhotos", ["max": String(maxPhotos)]))
            }
        }
    }

    private func stagePhoto(_ data: Data) async {
        let locale = appLocale
        switch await Task.detached(operation: { preparePhoto(data: data, locale: locale) }).value {
        case .ready(let photo):
            if state.photos.count < maxPhotos {
                state.photos.append(photo)
            } else {
                onNotice(t("thread.attachLimitPhotos", ["max": String(maxPhotos)]))
            }
        case .rejected(let reason): onNotice(reason)
        }
    }

    /// Photos, videos and files for a note, wherever they come from.
    private func stageForNote<Item: Sendable>(
        _ items: [Item],
        isVideo: (Item) -> Bool,
        with prepare: @escaping @MainActor (Item, String) async -> FileStageResult
    ) {
        let locale = appLocale
        let room = maxNoteFiles - state.files.count
        if items.count > room { onNotice(t("thread.attachLimitNote")) }
        let videoWork = stageNoteItems(
            Array(items.prefix(max(0, room))),
            isVideo: isVideo,
            prepare: { await prepare($0, locale) },
            onResults: { results in
                for result in results {
                    switch result {
                    case .ready(let file): state.files.append(file)
                    case .rejected(let reason): onNotice(reason)
                    }
                }
            },
            onVideosDone: { state.preparingVideo = nil }
        )
        if let videoWork { state.preparingVideo = videoWork }
    }

    /// Stage picked documents as outbound media. Same ceiling as photos (3 per
    /// text) because the server counts them the same way.
    private func stageMedia(_ result: Result<[URL], Error>) {
        guard case .success(let urls) = result else { return }
        var trimmed = false
        for url in urls {
            if state.photos.count >= maxPhotos {
                trimmed = true
                break
            }
            switch stageMmsMedia(pickedURL: url, locale: appLocale) {
            case .ready(let media):
                state.photos.append(media)
            case .rejected(let reason):
                onNotice(reason)
            }
        }
        if trimmed { onNotice(t("thread.attachLimitText", ["max": String(maxPhotos)])) }
    }
}

/// Passive hints under the pill: the segment meter (visible from 2+ parts,
/// amber at 4+, flat 3 for MMS) and the merge-field live preview — the same
/// drop-empty substitution the server applies at send time.
struct ComposerHints: View {
    let text: String
    let hasMedia: Bool
    let contactName: String?
    let businessName: String?
    /// #393: the server-resolved signature this send will carry, or nil. Same
    /// argument as the names above — it is part of what sends, so it is part of
    /// what the meter counts. Passed in rather than composed so the count cannot
    /// drift from the body the server bills.
    var identificationSuffix: String? = nil
    /// #274: the contact's service address, for {address} in the preview.
    var contactAddress: String? = nil
    /// #274: the signed-in member, for {my_name}.
    var senderName: String? = nil
    /// #274: this conversation's number in E.164, for {our_number}.
    var ourNumberE164: String? = nil

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // #415: measure what SENDS, not what was typed. This view already had
        // both names in hand for the preview below and gave the meter the raw
        // draft, so a message built around {business_name} — 15 characters
        // against "Wilson & Sons Plumbing and Heating" at 34 — was reported a
        // part short every time it went out.
        //
        // The encoding boundary is where it stops being a rounding error: an
        // accent or a curly apostrophe arriving through a name flips the WHOLE
        // message from GSM-7 to UCS-2 and per-part capacity falls from 160 to
        // 70. "Ménard Plomberie" and "O'Brien Heating" are the names this
        // product's Canada-first positioning actively courts.
        //
        // #393 adds the signature to that same string: merge fields first, then
        // sign, then estimate — the order the send path uses.
        //
        // #274: the meter counts the same values the preview renders, so an
        // address resolving into the body changes the part count exactly the
        // way a business name does.
        let sendsAs = Signature.append(
            MergeFields.applyMergeFields(
                text,
                values: MergeFields.Values(
                    contactName: contactName,
                    businessName: businessName,
                    contactAddress: contactAddress,
                    senderName: senderName,
                    ourNumber: ourNumberE164.map(MergeFields.formatNanpNumber)
                )
            ),
            suffix: identificationSuffix
        )
        let meter = segmentMeter(sendsAs, hasMedia: hasMedia, locale: appLocale)
        // A plain draft about to be SIGNED needs the preview too, or the one
        // case where the sent text differs from the typed text with no {token}
        // to hint at it is the case with no preview at all.
        let willSign = identificationSuffix != nil
            && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let showPreview = MergeFields.hasMergeFields(text) || willSign
        if meter.visible || showPreview {
            VStack(alignment: .leading, spacing: 2) {
                if meter.visible {
                    Text(meter.label)
                        .font(.golos(10.5))
                        .foregroundStyle(meter.warn ? BrandColor.overdueAmber : BrandColor.muted300)
                }
                if showPreview {
                    Text(AppStrings.translate(appLocale, "thread.sendsAs") + sendsAs)
                    .font(.golos(10.5))
                    .foregroundStyle(BrandColor.muted300)
                    .lineLimit(2)
                    // #274: the two tokens this side cannot answer honestly. A
                    // cached "next visit" would be confidently wrong the moment
                    // a teammate reschedules it, and a preview that is usually
                    // right is worse than one that says what it cannot show.
                    if MergeFields.hasServerOnlyTokens(text) {
                        Text(AppStrings.translate(appLocale, "thread.serverOnlyTokensNote"))
                            .font(.golos(10.5))
                            .foregroundStyle(BrandColor.muted300)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.bottom, 4)
        }
    }
}

/// The content types the file picker offers for an outbound text: the UTType
/// spellings of `mmsOutboundMediaTypes`. Offering `.item` would let someone
/// pick a .zip only to be turned away afterwards.
let mmsImporterContentTypes: [UTType] = {
    var types: [UTType] = [
        .image, .audio, .movie, .mpeg4Movie,
        .pdf, .vCard, .calendarEvent, .plainText,
    ]
    // 3GPP has no static constant, and a .ics file does not always resolve to
    // public.calendar-event. A kind you cannot pick is the same as one we
    // cannot send, so both are derived rather than assumed.
    types.append(contentsOf: [
        UTType(mimeType: "video/3gpp"),
        UTType(filenameExtension: "ics"),
    ].compactMap { $0 })
    return types
}()

/// A staged item with no thumbnail: its kind icon and its name.
struct StagedMediaChip: View {
    let media: StagedPhoto

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 2) {
            Image(systemName: media.kind.symbolName)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
            Text(media.name ?? attachmentLabel(kind: media.kind, count: 1, locale: appLocale))
                .font(.golos(8.5, weight: .semibold))
                .foregroundStyle(BrandColor.muted600)
                .lineLimit(1)
                .truncationMode(.middle)
        }
        .padding(.horizontal, 4)
        .frame(width: 56, height: 56)
        .background(BrandColor.inset, in: RoundedRectangle(cornerRadius: 8))
        .edge(RoundedRectangle(cornerRadius: 8), BrandColor.insetDeep, lineWidth: 0.5)
        .accessibilityElement(children: .combine)
    }
}

/// Removable staged previews above the pill: a thumbnail for a photo, a named
/// chip for everything else a text can carry.
struct PhotoChipsRow: View {
    let photos: [StagedPhoto]
    let onRemove: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(photos) { photo in
                    ZStack(alignment: .topTrailing) {
                        if photo.kind == .image, let image = UIImage(data: photo.bytes) {
                            Image(uiImage: image)
                                .resizable()
                                .aspectRatio(contentMode: .fill)
                                .frame(width: 56, height: 56)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                                .edge(RoundedRectangle(cornerRadius: 8), BrandColor.insetDeep, lineWidth: 0.5)
                        } else {
                            // No thumbnail to show, so say what it is instead of
                            // staging an anonymous grey square.
                            StagedMediaChip(media: photo)
                        }
                        Button {
                            onRemove(photo.id)
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.scaled(IconSize.standard))
                                .foregroundStyle(BrandColor.ink, BrandColor.paper)
                        }
                        .accessibilityLabel(
                            AppStrings.translate(appLocale, "thread.removeAttachment")
                        )
                        .offset(x: 6, y: -6)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
    }
}

/// What was picked for a note: photos and videos as they look, and other files by name.
struct FileChipsRow: View {
    let files: [StagedFile]
    let onRemove: @MainActor (String) -> Void
    /// #294: a press on a photo opens it to draw on.
    var onMarkUp: (@MainActor (String) -> Void)?
    /// Free space before the first and after the last.
    var inset: CGFloat = 16

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(files) { file in
                    if file.contentType.hasPrefix("image/") || file.contentType.hasPrefix("video/") {
                        thumbnail(file)
                    } else {
                        nameChip(file)
                    }
                }
            }
            .padding(.horizontal, inset)
            .padding(.vertical, 6)
        }
    }

    private func thumbnail(_ file: StagedFile) -> some View {
        ZStack(alignment: .topTrailing) {
            if let onMarkUp, file.contentType.hasPrefix("image/") {
                Button { onMarkUp(file.id) } label: { StagedFilePicture(file: file) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(file.name)
                    .accessibilityHint(AppStrings.translate(appLocale, "thread.drawOnPhoto"))
            } else {
                StagedFilePicture(file: file)
                    .accessibilityElement()
                    .accessibilityLabel(file.name)
            }
            Button { onRemove(file.id) } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(BrandColor.ink, BrandColor.paper)
            }
            .accessibilityLabel(removes(file))
            .offset(x: 6, y: -6)
        }
    }

    private func nameChip(_ file: StagedFile) -> some View {
        HStack(spacing: 6) {
            Text(file.name)
                .font(.golos(13))
                .lineLimit(1)
                .frame(maxWidth: 160)
            Button { onRemove(file.id) } label: {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted500)
            }
            .accessibilityLabel(removes(file))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .edge(RoundedRectangle(cornerRadius: 16), BrandColor.insetDeep)
    }

    private func removes(_ file: StagedFile) -> String {
        AppStrings.translate(appLocale, "thread.removeNamed", ["name": file.name])
    }
}

/// Saved-replies picker: search over GET /v1/templates, tap to insert.
@MainActor
struct TemplatePickerSheet: View {
    let loadTemplates: @MainActor () async throws -> [Template]
    /// #475: the body AND which saved reply it came from. Nothing downstream
    /// can recover the second from the first — by send time the words have
    /// been merged and possibly edited.
    let onPick: @MainActor (String, String) -> Void

    @State private var state: LoadState<[Template]> = .loading
    @State private var query = ""
    @State private var retryKey = 0

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(t("thread.savedReplies"))
                .font(.display(21))
                .foregroundStyle(BrandColor.ink)
            content
        }
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(BrandColor.canvas.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .task(id: retryKey) {
            state = .loading
            do {
                state = .ready(try await loadTemplates())
            } catch {
                state = .failed(error.userMessage)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            ListSkeleton(rows: 4, avatar: true, lines: 1)
        case .failed(let message):
            LoadError(message: message) { retryKey += 1 }
        case .ready(let templates):
            if templates.isEmpty {
                EmptyState(title: t("thread.noTemplates"), size: .panel, fill: true)
            } else {
                let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
                let matches = templates.filter { template in
                    trimmed.isEmpty ||
                        template.name.localizedCaseInsensitiveContains(trimmed) ||
                        template.body.localizedCaseInsensitiveContains(trimmed)
                }
                searchField
                ScrollView {
                    if matches.isEmpty {
                        EmptyState(title: t("thread.nothingMatches"), size: .panel)
                    } else {
                        PaperCard {
                            ForEach(matches, id: \.id) { template in
                                Button {
                                    onPick(template.body, template.id)
                                } label: {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(template.name)
                                            .font(.golos(13.5, weight: .bold))
                                            .foregroundStyle(BrandColor.ink)
                                        Text(MergeFields.nameMergeFields(template.body, locale: appLocale))
                                            .font(.golos(12))
                                            .foregroundStyle(BrandColor.muted600)
                                            .lineLimit(2)
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.horizontal, 15)
                                    .padding(.vertical, 13)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                if template.id != matches.last?.id {
                                    RowDivider()
                                }
                            }
                        }
                    }
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
    }

    private var searchField: some View {
        SearchField(query: $query, placeholder: t("thread.searchTemplates"))
    }
}

// MARK: - Previews

#Preview("Composer") {
    composerFixture()
}

/// The reply box on its own, for the preview and the #238 accessibility audit.
@MainActor
func composerFixture() -> some View {
    VStack {
        Spacer()
        ThreadComposerView(
            state: ComposerState(draftKey: "preview", drafts: ComposerDrafts()),
            noteOnly: false,
            banner: nil,
            contactName: "Dana Whitcomb",
            businessName: "Loonext Fencing",
            loadTemplates: { [] },
            onSendText: { _, _, _, _ in true },
            onSaveNote: { _, _, _, _ in },
            onNotice: { _ in }
        )
    }
}

#Preview("Composer — opted out") {
    VStack {
        Spacer()
        ThreadComposerView(
            state: ComposerState(draftKey: "preview-gated", drafts: ComposerDrafts()),
            noteOnly: false,
            banner: .optedOut(carrierBlocked: true),
            contactName: "Dana Whitcomb",
            businessName: "Loonext Fencing",
            loadTemplates: { [] },
            onSendText: { _, _, _, _ in true },
            onSaveNote: { _, _, _, _ in },
            onNotice: { _ in }
        )
    }
}

/// Names a teammate on an internal note.
///
/// The list is the SERVER's answer to who may be named here, never a filter
/// over the whole team: a teammate who cannot open this thread must not be
/// offered, because the note quotes the customer.
@MainActor
struct MentionPickerSheet: View {
    let load: @MainActor () async -> [MentionableMember]
    let onPick: @MainActor (MentionableMember) -> Void

    @State private var members: [MentionableMember]?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(AppStrings.translate(appLocale, "thread.mentionTeammate"))
                .font(.display(21))
                .foregroundStyle(BrandColor.ink)
            content
        }
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(BrandColor.canvas.ignoresSafeArea())
        .presentationDetents([.medium])
        .presentationDragIndicator(.visible)
        .task { members = await load() }
    }

    @ViewBuilder
    private var content: some View {
        if let rows = members {
            if rows.isEmpty {
                Text(AppStrings.translate(appLocale, "thread.noMentionable"))
                    .font(.golos(12.5))
                    .foregroundStyle(BrandColor.muted600)
                    .padding(.vertical, 16)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(rows) { member in
                            Button {
                                onPick(member)
                            } label: {
                                Text(displayName(member))
                                    .font(.golos(15))
                                    .foregroundStyle(BrandColor.ink)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.vertical, 14)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        } else {
            ListSkeleton(rows: 4, avatar: true, lines: 1)
        }
    }

    private func displayName(_ member: MentionableMember) -> String {
        let trimmed = member.display_name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty
            ? AppStrings.translate(appLocale, "thread.teammate")
            : trimmed
    }
}
