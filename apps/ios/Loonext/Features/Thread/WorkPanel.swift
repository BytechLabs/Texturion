import SwiftUI

/// Their number when the name isn't it, their address and what is worth knowing about them.
func whoLines(_ detail: ConversationDetail, contact: Contact?) -> [String] {
    let phone = formatPhone(detail.contact_phone_e164 ?? detail.contact.phone_e164)
    let isNamed = (contact?.name ?? detail.contact.name) != nil
    let lines = [
        isNamed ? phone : nil,
        contact?.address ?? detail.contact.address,
        contact?.notes ?? detail.contact.notes,
    ]
    return lines.compactMap { $0 }.filter { !$0.isBlank }
}

/// What somebody can press in the list behind the customer's name.
struct WorkPanelActions {
    let onRetryTasks: @MainActor () -> Void
    let onTaskDone: @MainActor (TaskItem) -> Void
    let onNewTask: @MainActor () -> Void
    let onOpenTask: @MainActor (_ taskId: String) -> Void
    let onOpenNote: @MainActor (_ noteId: String) -> Void
    let onOpenGallery: @MainActor () -> Void
    let onOpenHistory: @MainActor () -> Void
    let onOpenDetails: @MainActor () -> Void
}

/// Everything about a customer that isn't a text (D245): the money and the tasks, under
/// who they are, then the ways to the rest, their notes first. The name and the line under it
/// both open it. What that line leads with carries the same colour here.
///
/// Mirrors `apps/web/src/components/thread/work-panel.tsx`.
struct WorkPanel<MoneyForm: View>: View {
    /// Their number, address and what is worth knowing about them: what there is of it.
    let who: [String]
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
    @State private var showsNotes = false
    @Environment(\.appLocale) private var appLocale

    /// What can wait is an ordinary row here.
    private var lead: LeadLine? { work.lead?.isQuiet == false ? work.lead : nil }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func tone(of id: String) -> LeadTone? { lead?.id == id ? lead?.tone : nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MoreRow(
                label: who.first ?? t("thread.customerDetails"),
                under: Array(who.dropFirst()),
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
            if !work.notes.isEmpty { notes }
            if hasFiles { MoreRow(label: t("thread.photosAndFiles"), onOpen: actions.onOpenGallery) }
            MoreRow(label: t("thread.whatHappened"), onOpen: actions.onOpenHistory)
        }
    }

    private var moneySection: some View {
        WorkSection(title: t("thread.workMoney"), addLabel: t("thread.addMoneyAria"), add: money.actions) {
            if money.failed { couldNotRead(onRetryMoney) }
            MoneyLines(lines: money.lines, pressing: lead)
            moneyForm
        }
    }

    private var taskSection: some View {
        let done = work.tasks.filter(\.task.done)
        let open = work.tasks.filter { !$0.task.done }
        let newTask = LineAction(id: "task", label: t("thread.newTask"), onSelect: actions.onNewTask)
        return WorkSection(title: t("thread.workTasks"), addLabel: newTask.label, add: canWrite ? [newTask] : []) {
            if work.tasksFailed { couldNotRead(actions.onRetryTasks) }
            ForEach(showsDone ? open + done : open) { row in taskLine(row) }
            if !done.isEmpty {
                FoldButton(
                    label: showsDone ? t("thread.hideDone") : t("thread.showDone", ["count": String(done.count)]),
                    isOpen: $showsDone
                )
                .workFold()
            }
        }
    }

    private func taskLine(_ row: WorkTask) -> TaskLine {
        // Ticking it is already here, so only a different step is worth a button.
        let step = lead?.id == row.id && lead?.finishes == false ? lead?.step : nil
        var finish: (@MainActor () -> Void)?
        if canWrite && row.task.doneToggleAllowed {
            finish = { actions.onTaskDone(row.task) }
        }
        return TaskLine(
            row: row,
            tone: tone(of: row.id),
            step: step,
            onDone: finish,
            onOpen: { actions.onOpenTask(row.id) }
        )
    }

    @ViewBuilder
    private var notes: some View {
        FoldRow(label: t("thread.workNotes"), count: work.notes.count, isOpen: $showsNotes)
        if showsNotes {
            ForEach(work.notes, id: \.id) { note in
                NoteLine(
                    note: note,
                    author: note.sent_by_user_id.flatMap { memberNames[$0] } ?? t("thread.teammate"),
                    tone: tone(of: note.id)
                ) { actions.onOpenNote(note.id) }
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
    @ViewBuilder let rows: Rows

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(title)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                adding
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
            .font(.scaled(IconSize.large))
            .foregroundStyle(BrandColor.muted500)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }
}

private let finishedOpacity = 0.65

private struct TaskLine: View {
    let row: WorkTask
    let tone: LeadTone?
    let step: NextStep?
    let onDone: (@MainActor () -> Void)?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var done: Bool { row.task.done }
    private var ink: Color { tone?.ink ?? BrandColor.ink }

    private var quiet: Color {
        if let tone { return tone.ink.opacity(underOpacity) }
        return row.isLate ? BrandColor.overdueAmber : BrandColor.muted500
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            Button { onDone?() } label: {
                TaskDoneRing(isDone: done, outline: tone?.ink ?? BrandColor.muted500)
            }
            .buttonStyle(.plain)
            .disabled(onDone == nil)
            .accessibilityLabel(t(done ? "contactsTasks.markNotDone" : "contactsTasks.markDone"))
            .accessibilityValue(row.task.title)
            // With no room for both, the button goes under the words.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    words.frame(minWidth: 150, maxWidth: .infinity, alignment: .leading)
                    next
                }
                VStack(alignment: .leading, spacing: 0) {
                    words.frame(maxWidth: .infinity, alignment: .leading)
                    next.padding(.bottom, 8)
                }
            }
        }
        .padding(.leading, 5)
        .padding(.trailing, 16)
        .background(tone?.fill ?? .clear)
    }

    @ViewBuilder
    private var next: some View {
        if let step { NextStepButton(step: step, tone: tone) }
    }

    private var words: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                Text(row.task.title)
                    .font(.golos(15, weight: done ? .regular : .medium))
                    .foregroundStyle(ink)
                    .strikethrough(done)
                    .lineLimit(2)
                    .opacity(done ? finishedOpacity : 1)
                if !row.line.isEmpty, !done {
                    LineUnder(text: row.line, isVisit: row.when?.booked == true, color: quiet, lines: 2)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(t("thread.openTask"))
    }
}

/// Pressing it goes to the note, where it was written.
private struct NoteLine: View {
    let note: Message
    let author: String
    let tone: LeadTone?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var done: Bool { note.done_at != nil }

    var body: some View {
        let ink = tone?.ink ?? BrandColor.ink
        let quiet = tone == nil ? BrandColor.muted500 : ink.opacity(underOpacity)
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
                Text("\(author), \(relativeTime(note.created_at))")
                    .font(.golos(13))
                    .foregroundStyle(quiet)
                    .accessibilityLabel("\(author), \(TimestampFormat.spoken(note.created_at, locale: appLocale))")
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .background(tone?.fill ?? .clear)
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
private struct FoldRow: View {
    let label: String
    let count: Int
    @Binding var isOpen: Bool

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 8) {
                Text(label).foregroundStyle(BrandColor.ink)
                Spacer(minLength: 8)
                Text(String(count)).foregroundStyle(BrandColor.muted500)
                Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .font(.golos(15))
            .padding(.horizontal, 16)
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
