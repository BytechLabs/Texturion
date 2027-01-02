import SwiftUI

private let commentBodyMax = 4000

/// The note box, always in view under the task. A note and its files are kept on the phone
/// first, so no signal loses neither (D226).
@MainActor
struct TaskNoteComposer: View {
    let outbox: OutboxCoordinator
    let meUserId: String
    let companyId: String
    /// Set for a task made from a text, whose notes show in the customer's conversation too.
    let conversationId: String?
    let taskId: String
    let onKept: @MainActor () -> Void
    /// `#` offers tasks and customers to refer to.
    let referenceSearch: @MainActor (String) async -> [ReferencePick]

    /// The words stay on the phone until they are posted, so closing the task loses none.
    @State private var draft: ComposerState?
    @State private var body_ = ""
    @State private var staged: [StagedFile] = []
    @State private var error: String?
    @State private var fileSource: NoteFileSource?
    @State private var referencePickerOpen = false

    @Environment(\.appLocale) private var appLocale

    private var maxLength: Int { conversationId == nil ? commentBodyMax : noteBodyMax }
    private var isEmpty: Bool { body_.isBlank && staged.isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !staged.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(staged) { file in
                            Button {
                                staged.removeAll { $0.id == file.id }
                                discardStagedFile(file)
                            } label: {
                                HStack(spacing: 4) {
                                    Text(file.name)
                                        .font(.golos(13))
                                        .lineLimit(1)
                                    Image(systemName: "xmark")
                                        .font(.scaled(IconSize.small))
                                        .accessibilityHidden(true)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(BrandColor.insetDeep, in: Capsule())
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(
                                AppStrings.translate(
                                    appLocale,
                                    "contactsTasks.removeNamed",
                                    ["name": file.name]
                                )
                            )
                        }
                    }
                }
            }
            InlineError(error)
            HStack(alignment: .bottom, spacing: 0) {
                Menu {
                    AttachmentSourceActions(
                        locale: appLocale,
                        onCamera: { pick(.camera) },
                        onPhotos: { pick(.photos) },
                        onFiles: { pick(.files) }
                    )
                } label: {
                    Image(systemName: "paperclip")
                        .font(.scaled(IconSize.standard, inside: 44))
                        .foregroundStyle(BrandColor.muted600)
                        .iconRoom(44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .disabled(staged.count >= maxNoteFiles)
                .accessibilityLabel(
                    AppStrings.translate(appLocale, "contactsTasks.attachFiles")
                )
                TextField(
                    AppStrings.translate(appLocale, "contactsTasks.notePlaceholder"),
                    text: $body_,
                    axis: .vertical
                )
                    .font(.golos(15))
                    .padding(.vertical, 12)
                    .frame(minHeight: 44)
                    .lineLimit(1 ... 4)
                    .onChange(of: body_) { previous, next in
                        guard next != draft?.text else { return }
                        draft?.onTextChange(next)
                        if next.count > maxLength {
                            body_ = String(next.prefix(maxLength))
                        }
                        if opensReferencePicker(previous: previous, value: next) {
                            referencePickerOpen = true
                        }
                    }
                Button {
                    post()
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.scaled(IconSize.standard, weight: .semibold, inside: 38))
                        .foregroundStyle(BrandColor.paper)
                        .iconRoom(38)
                        .background(BrandColor.ink, in: Circle())
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .disabled(isEmpty)
                .opacity(isEmpty ? 0.4 : 1)
                .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.notePost"))
            }
            .padding(.horizontal, 3)
            .padding(.vertical, 3)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
            .shadow(color: Color.black.opacity(0.07), radius: 4, y: 2)
        }
        .onAppear {
            guard draft == nil else { return }
            let kept = ComposerState(draftKey: "task:\(taskId)", drafts: ComposerDrafts())
            draft = kept
            body_ = kept.text
        }
        .padding(.horizontal, 14)
        .padding(.top, 6)
        .padding(.bottom, 10)
        .referencePickerSheet(isPresented: $referencePickerOpen, search: referenceSearch) { pick in
            body_ = insertingReference(into: body_, insert: pick.insertText)
        }
        .noteFilePicker(
            $fileSource,
            room: maxNoteFiles - staged.count,
            onPicked: { staged += $0 },
            onProblem: { error = $0 }
        )
    }

    private func pick(_ source: NoteFileSource) {
        error = nil
        fileSource = source
    }

    private func post() {
        let row = QueuedSend(
            localId: UUID().uuidString,
            companyId: companyId,
            conversationId: conversationId ?? "",
            body: body_.trimmingCharacters(in: .whitespacesAndNewlines),
            createdAt: ISO8601DateFormatter().string(from: Date()),
            ownerUserId: meUserId,
            kind: .note,
            taskId: taskId
        )
        guard outbox.store.enqueue(row, media: staged.map(\.forOutbox)) else {
            error = AppStrings.translate(appLocale, "thread.noteCannotKeep")
            return
        }
        Haptics.confirm()
        staged.forEach(discardStagedFile)
        staged = []
        body_ = ""
        draft?.clearForSend()
        error = nil
        onKept()
        outbox.requestFlush()
    }
}
