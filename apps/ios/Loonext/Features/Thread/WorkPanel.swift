import SwiftUI

/// Their number when the name isn't it, and their address.
func whoLines(_ detail: ConversationDetail, contact: Contact?) -> [String] {
    let phone = formatPhone(detail.contact_phone_e164 ?? detail.contact.phone_e164)
    let isNamed = (contact?.name ?? detail.contact.name) != nil
    let lines = [
        isNamed ? phone : nil,
        contact?.address ?? detail.contact.address,
    ]
    return lines.compactMap { $0 }.filter { !$0.isBlank }
}

/// What is written down about them for good: a gate code, a dog, when to ring.
func memoOf(_ detail: ConversationDetail, contact: Contact?) -> String? {
    let memo = (contact?.notes ?? detail.contact.notes)?.trimmingCharacters(in: .whitespacesAndNewlines)
    return memo.flatMap { $0.isEmpty ? nil : $0 }
}

private let moneySectionId = "money"

/// Scrolls to the money when a form opens in it, so its heading stays in sight with the way out.
struct ShowsMoneyForm: ViewModifier {
    let openedFor: String?

    func body(content: Content) -> some View {
        ScrollViewReader { proxy in
            content.onChange(of: openedFor) { _, opened in
                guard opened != nil else { return }
                // The form is laid out by the next turn.
                Task { withAnimation { proxy.scrollTo(moneySectionId, anchor: .top) } }
            }
        }
    }
}

/// What somebody can press in the list behind the customer's name.
struct WorkPanelActions {
    let onRetryTasks: @MainActor () -> Void
    let onTaskDone: @MainActor (TaskItem) -> Void
    let onNewTask: @MainActor () -> Void
    let onOpenTask: @MainActor (_ taskId: String) -> Void
    let onOpenGallery: @MainActor () -> Void
    let onOpenHistory: @MainActor () -> Void
    let onOpenDetails: @MainActor () -> Void
}

/// Everything about a customer that isn't a text (D245): the money and the tasks, under
/// who they are, then the ways to the rest, their notes first. The name and the line under it
/// both open it. What the line leads with keeps its colour and its button here, so it is
/// the same thing in both places.
///
/// Mirrors `apps/web/src/components/thread/work-panel.tsx`.
struct WorkPanel<MoneyForm: View>: View {
    /// Their number and address: what there is of it.
    let who: [String]
    let tags: [Tag]
    /// What is written down about them for good, listed with the notes so there is one place to look.
    let memo: String?
    let work: ThreadWork
    let money: ThreadMoney
    let memberNames: [String: String]
    let canWrite: Bool
    let hasFiles: Bool
    let onRetryMoney: @MainActor () -> Void
    let actions: WorkPanelActions
    /// The quote being written, and why the last step didn't work.
    @ViewBuilder let moneyForm: MoneyForm

    @State private var showsDone = false
    @State private var notesFold: Bool?
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// What can wait is an ordinary row here.
    private var lead: LeadLine? { work.lead.flatMap { $0.isQuiet ? nil : $0 } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MoreRow(
                label: who.first ?? t("thread.customerDetails"),
                under: Array(who.dropFirst()),
                tags: tags,
                hint: t("thread.customerDetails"),
                onOpen: actions.onOpenDetails
            )
            Divider()
            if !money.lines.isEmpty || !money.actions.isEmpty || money.failed {
                moneySection
                Divider()
            }
            taskSection
            Divider()
            if !work.notes.isEmpty || memo != nil { notes }
            if hasFiles { MoreRow(label: t("thread.photosAndFiles"), onOpen: actions.onOpenGallery) }
            MoreRow(label: t("thread.whatHappened"), onOpen: actions.onOpenHistory)
        }
    }

    private var moneySection: some View {
        WorkSection(
            title: t("thread.workMoney"), addLabel: t("thread.addMoneyAria"), add: money.actions,
            onClose: money.closeForm
        ) {
            if money.failed { couldNotRead(onRetryMoney) }
            moneyForm
            // Beside a form, the amount of another job gets typed into it.
            if money.closeForm == nil { MoneyLines(lines: money.lines, lead: lead) }
        }
        .id(moneySectionId)
    }

    private var taskSection: some View {
        let done = work.tasks.filter(\.task.done)
        let open = work.tasks.filter { !$0.task.done && !work.sold.contains($0.id) }
        let newTask = LineAction(id: "task", label: t("thread.newTask"), onSelect: actions.onNewTask)
        return WorkSection(title: t("thread.workTasks"), addLabel: newTask.label, add: canWrite ? [newTask] : []) {
            if work.tasksFailed { couldNotRead(actions.onRetryTasks) }
            ForEach(open) { row in taskLine(row) }
            if !done.isEmpty {
                FoldButton(
                    label: showsDone ? t("thread.hideDone") : t("thread.showDone", ["count": String(done.count)]),
                    isOpen: $showsDone
                )
                .workFold()
                if showsDone { ForEach(done) { row in taskLine(row) } }
            }
        }
    }

    private func taskLine(_ row: WorkTask) -> TaskLine {
        var finish: (@MainActor () -> Void)?
        if canWrite && row.task.doneToggleAllowed {
            finish = { actions.onTaskDone(row.task) }
        }
        return TaskLine(
            row: row,
            lead: lead?.id == row.id ? lead : nil,
            onDone: finish,
            onOpen: { actions.onOpenTask(row.id) }
        )
    }

    /// Open by themselves when the line is about one of them.
    private var showsNotes: Binding<Bool> {
        Binding(
            get: { notesFold ?? work.notes.contains { $0.id == lead?.id } },
            set: { notesFold = $0 }
        )
    }

    @ViewBuilder
    private var notes: some View {
        FoldRow(label: t("thread.workNotes"), count: work.notes.count + (memo == nil ? 0 : 1), isOpen: showsNotes)
        if showsNotes.wrappedValue {
            if let memo { MemoLine(memo: memo, onOpen: actions.onOpenDetails) }
            ForEach(work.notes, id: \.id) { note in
                NoteLine(
                    note: note,
                    author: note.sent_by_user_id.flatMap { memberNames[$0] } ?? t("thread.teammate"),
                    tone: lead?.id == note.id ? lead?.tone : nil
                ) { work.openNote(note.id) }
            }
        }
    }

    private func couldNotRead(_ retry: @escaping @MainActor () -> Void) -> some View {
        LoadError(message: t("common.loadFailed"), variant: .inline, onRetry: retry)
            .padding(.horizontal, 16)
    }
}

private struct WorkSection<Rows: View>: View {
    let title: String
    let addLabel: String
    let add: [LineAction]
    /// While a form is open here, the way out stands where the way in was.
    var onClose: (@MainActor () -> Void)?
    @ViewBuilder let rows: Rows

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(title)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                if let onClose { CloseFormButton(onPress: onClose) } else { adding }
            }
            .frame(minHeight: 48)
            .padding(.leading, 16)
            .padding(.trailing, 6)
            rows
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 6)
    }

    @ViewBuilder
    private var adding: some View {
        if add.count == 1, let only = add.first {
            Button { only.onSelect() } label: { plus }
                .buttonStyle(.plain)
                .accessibilityLabel(only.label)
        } else if !add.isEmpty {
            Menu { LineActionButtons(actions: add) } label: { plus }
                .accessibilityLabel(addLabel)
        }
    }

    private var plus: some View {
        Image(systemName: "plus")
            .font(.scaled(IconSize.large, inside: 44))
            .foregroundStyle(BrandColor.muted500)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }
}

private let finishedOpacity = 0.65

private struct TaskLine: View {
    let row: WorkTask
    /// What the line under the name says about it, when it leads with this one.
    let lead: LeadLine?
    let onDone: (@MainActor () -> Void)?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var done: Bool { row.task.done }

    private var tone: LeadTone? { lead?.tone ?? (row.isLate ? .late : nil) }
    private var ink: Color { tone?.ink ?? BrandColor.ink }
    private var quiet: Color { tone?.ink.opacity(0.8) ?? BrandColor.muted500 }

    /// The circle already finishes it, so only a different step is worth a button.
    private var step: NextStep? {
        guard let lead, !lead.isFinishing else { return nil }
        return lead.step
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            Button { onDone?() } label: {
                TaskDoneRing(isDone: done, outline: quiet)
            }
            .buttonStyle(.plain)
            .disabled(onDone == nil)
            .accessibilityLabel(t(done ? "contactsTasks.markNotDone" : "contactsTasks.markDone"))
            .accessibilityValue(row.task.title)
            WordsAndStep(step: step, tone: tone ?? .plain) { words }
                .padding(.bottom, step == nil ? 0 : 4)
        }
        .padding(.leading, 5)
        .padding(.trailing, 16)
        .background(tone?.fill ?? Color.clear)
    }

    private var words: some View {
        Button(action: onOpen) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 4) {
                        Text(row.task.title)
                            .font(.golos(15, weight: done ? .regular : .medium))
                            .foregroundStyle(ink)
                            .strikethrough(done)
                            .lineLimit(2)
                            .opacity(done ? finishedOpacity : 1)
                        // Beside the words, as on the line, so it isn't taken for more of the button.
                        if step != nil { arrow }
                    }
                    if let blocker { blocked(blocker) }
                    if !done || !row.line.isEmpty { under }
                    if !done, row.clash {
                        PlannerWarningRow(text: t("contactsTasks.offerBusy")).foregroundStyle(ink)
                    }
                    if let lead, lead.told == .outdated { outdated(lead.title) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if step == nil { arrow }
            }
            .multilineTextAlignment(.leading)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(t("thread.openTask"))
    }

    /// It can't start yet, however urgent it is.
    private var blocker: String? { done ? nil : row.task.blocked_by }

    private func blocked(_ blocker: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: "pause.circle")
                .font(.scaled(IconSize.small))
                .accessibilityHidden(true)
            (Text(t("taskRefs.relBlockedBy")).font(.golos(13, weight: .medium)) + Text(" " + blocker))
                .font(.golos(13))
                .lineLimit(1)
        }
        .foregroundStyle(ink)
    }

    /// They were told another time than the one over it.
    private func outdated(_ words: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: "exclamationmark.triangle")
                .font(.scaled(IconSize.small))
                .accessibilityHidden(true)
            Text(words)
                .font(.golos(13, weight: .medium))
        }
        .foregroundStyle(ink)
    }

    private var under: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if !done, blocker == nil {
                TaskPriorityMark(priority: row.task.priorityValue, ink: tone?.ink)
            }
            let line = switch lead?.told {
            case .holds: lead?.title ?? ""
            case .outdated: row.day
            default: row.line
            }
            if !line.isEmpty {
                LineUnder(
                    text: line,
                    isVisit: row.when?.booked == true,
                    color: quiet,
                    lines: lead?.told == nil ? 2 : nil
                )
            }
        }
    }

    private var arrow: some View {
        Image(systemName: "chevron.right")
            .font(.scaled(IconSize.small, weight: .medium))
            .foregroundStyle(quiet)
            .accessibilityHidden(true)
    }
}

/// What their details say about them for good. Pressing it goes there.
private struct MemoLine: View {
    let memo: String
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                Text(memo)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                Text(AppStrings.translate(appLocale, "thread.inTheirDetails"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Pressing it goes to the note, where it was written.
private struct NoteLine: View {
    let note: Message
    let author: String
    /// Set when the line under the name leads with this one.
    let tone: LeadTone?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var done: Bool { note.done_at != nil }
    private var ink: Color { tone?.ink ?? BrandColor.ink }
    private var quiet: Color { tone?.ink.opacity(0.8) ?? BrandColor.muted500 }
    private var written: TimedText {
        timedText(locale: appLocale) { time in "\(author), \(time(note.created_at))" }
    }

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    if note.pinned_at != nil {
                        Image(systemName: "pin")
                            .font(.scaled(IconSize.small))
                            .foregroundStyle(quiet)
                            .accessibilityLabel(AppStrings.translate(appLocale, "thread.pinnedOnTop"))
                    }
                    Text(noteSnippet(note, locale: appLocale))
                        .font(.golos(15))
                        .foregroundStyle(ink)
                        .strikethrough(done)
                        .lineLimit(3)
                        .opacity(done ? finishedOpacity : 1)
                }
                Text(written.visible)
                    .font(.golos(13))
                    .foregroundStyle(quiet)
                    .spokenAs(written)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .background(tone?.fill ?? Color.clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

extension FoldButton {
    /// Where it sits under a list in the work panel.
    func workFold() -> some View {
        controlSize(.small)
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
    }
}

/// A list that opens where it stands, and how many are in it.
struct FoldRow: View {
    let label: String
    var count: Int?
    var font = Font.golos(15)
    var inset: CGFloat = 16
    @Binding var isOpen: Bool

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 8) {
                Text(label).foregroundStyle(BrandColor.ink)
                Spacer(minLength: 8)
                if let count { CountPill(count) }
                Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .font(font)
            .padding(.horizontal, inset)
            .padding(.vertical, 8)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// The way to a list of its own, or to more about what it says.
struct MoreRow: View {
    let label: String
    var under: [String] = []
    var tags: [Tag] = []
    var hint = ""
    var inset: CGFloat = 16
    let onOpen: @MainActor () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack {
                VStack(alignment: .leading, spacing: 1) {
                    Text(label)
                        .font(.golos(15, weight: under.isEmpty ? .regular : .medium))
                        .foregroundStyle(BrandColor.ink)
                    ForEach(under, id: \.self) { line in
                        Text(line)
                            .font(.golos(13))
                            .foregroundStyle(BrandColor.muted500)
                            .lineLimit(2)
                    }
                    if !tags.isEmpty {
                        WrappingRows(spacing: 4, lineSpacing: 4) {
                            ForEach(tags, id: \.id) { TagChip(tag: $0) }
                        }
                        .padding(.top, 4)
                    }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, inset)
            .padding(.vertical, 8)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(hint)
    }
}
