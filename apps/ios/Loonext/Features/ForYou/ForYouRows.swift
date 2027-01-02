import SwiftUI

private let leadSize: CGFloat = 38

/// Who, and one line about them. Pressing it opens the conversation.
struct PersonRow: View {
    let name: String?
    let phone: String?
    let detail: TimedText?
    var detailColor = BrandColor.muted600
    var at: String?
    /// The dot of something nobody has opened yet, by the time.
    var isNew = false
    var chip: DsChip?
    var isBlocked = false
    var isOptedOut = false
    /// Stands where the face would, for a row that is about something else.
    var sign: RowSign?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var knownName: String? { name.flatMap { $0.isBlank ? nil : $0 } }

    private var shownName: String {
        knownName ?? phone.map(formatPhone) ?? AppStrings.translate(appLocale, "inbox.forYouUnknownCaller")
    }

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                if let sign {
                    sign
                } else {
                    InitialsAvatar(name: shownName, size: leadSize)
                }
                VStack(alignment: .leading, spacing: 2) {
                    title
                    if let detail {
                        Text(detail.visible)
                            .spokenAs(detail)
                            // What stands out doesn't rest on its colour alone.
                            .font(.golos(12, weight: detailColor == BrandColor.muted600 ? .regular : .semibold))
                            .foregroundStyle(detailColor)
                            .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .phoneNumberCopyOnHold(knownName == nil ? phone : nil)
    }

    private var hasSign: Bool { chip != nil || isBlocked || isOptedOut }

    /// Past large text the chip and the time drop under the name, so none is cut.
    /// Before that, only a chip that doesn't fit beside the name does.
    @ViewBuilder
    private var title: some View {
        if textSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 2) {
                shownNameText.lineLimit(2)
                signs
                time
            }
        } else if hasSign {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    shownNameText.lineLimit(1).fixedSize(horizontal: true, vertical: false)
                    signs
                    Spacer(minLength: 0)
                    time
                }
                VStack(alignment: .leading, spacing: 4) {
                    nameAndTime
                    signs
                }
            }
        } else {
            nameAndTime
        }
    }

    private var nameAndTime: some View {
        HStack(spacing: 8) {
            shownNameText.lineLimit(1)
            Spacer(minLength: 0)
            time
        }
    }

    private var shownNameText: some View {
        Text(shownName)
            .font(.golos(13.5, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
    }

    @ViewBuilder
    private var signs: some View {
        if let chip { chip }
        if isBlocked {
            BlockedBadge()
        } else if isOptedOut {
            OptedOutBadge()
        }
    }

    @ViewBuilder
    private var time: some View {
        if let at {
            HStack(spacing: 6) {
                if isNew { AttentionDot() }
                Text(relativeTime(at))
                    .exactTime(at)
                    .font(.golos(11))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.muted500)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
        }
    }
}

struct RowSign: View {
    let symbol: String
    var color = BrandColor.muted600

    var body: some View {
        Image(systemName: symbol)
            .font(.scaled(IconSize.standard, inside: leadSize))
            .foregroundStyle(color)
            .frame(width: leadSize, height: leadSize)
            .background(BrandColor.avatarTint, in: Circle())
            .accessibilityHidden(true)
    }
}

/// When a task happens, who for and where. `onDone` ticks it off, and is nil where that isn't offered.
struct TaskQueueRow<Row: QueuedTask>: View {
    let task: Row
    var onDone: (@MainActor () -> Void)?
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    var body: some View {
        TickRow(title: task.title, tick: tick, isQuiet: task.teammate_visit != nil, onOpen: onOpen) { details }
    }

    private var tick: RowTick? {
        onDone.map { RowTick(says: AppStrings.translate(appLocale, "contactsTasks.markDone"), action: $0) }
    }

    @ViewBuilder
    private var details: some View {
        let place = queuedTaskPlace(task)
        if let timing = queuedTaskTiming(task, clock: TaskClock(in: workspaceZone), locale: appLocale) {
            RowDetail(
                text: timing.text,
                symbol: timing.booked ? "calendar" : nil,
                isLate: timing.late
            )
        }
        if !place.isEmpty { RowDetail(text: plainText(place)) }
    }
}

/// The tick for one task, or none where that isn't offered.
func finishing(
    _ task: ForYouTask, _ complete: (@MainActor (ForYouTask) -> Void)?
) -> (@MainActor () -> Void)? {
    guard let complete else { return nil }
    return { complete(task) }
}

/// Ticks a row off, and what a screen reader calls that.
struct RowTick {
    let says: String
    let action: @MainActor () -> Void
}

/// What to do, and under it when and where.
struct TickRow<Details: View>: View {
    let title: String
    let tick: RowTick?
    /// Somebody else goes that day, so it steps back behind the reader's own visits.
    var isQuiet = false
    let onOpen: @MainActor () -> Void
    @ViewBuilder let details: Details

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(spacing: 7) {
            if let tick {
                Button(action: tick.action) { TaskDoneRing(isDone: false) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(tick.says)
                    .accessibilityValue(title)
            }
            Button(action: onOpen) { words }
                .buttonStyle(.plain)
        }
        // The ring sits inside its 44 points, so this puts it level with the faces.
        .padding(.leading, tick == nil ? 16 : 13)
        .padding(.trailing, 16)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(isQuiet ? BrandColor.muted600 : BrandColor.ink)
                .lineLimit(textSize.isAccessibilitySize ? nil : 1)
                .multilineTextAlignment(.leading)
            WrappingRows(spacing: 10, lineSpacing: 0) { details }
        }
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
    }
}

struct RowDetail: View {
    let text: TimedText
    var symbol: String?
    var isLate = false

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(spacing: 4) {
            if let symbol {
                Image(systemName: symbol)
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
            }
            Text(text.visible)
                .spokenAs(text)
                .font(.golos(12, weight: isLate ? .semibold : .regular))
                .lineLimit(textSize.isAccessibilitySize ? nil : 1)
                .multilineTextAlignment(.leading)
        }
        .foregroundStyle(isLate ? BrandColor.overdueAmber : BrandColor.muted600)
    }
}

/// How many rows with a menu show until somebody asks for the rest.
private let menuRowsShown = 5

extension Array {
    /// The rows to show first. One or two are never left out alone: "Show all" takes a press and a line itself.
    var firstMenuRows: [Element] { count < menuRowsShown + 3 ? self : Array(prefix(menuRowsShown)) }
}

/// Who, what for and how much. Pressing it says what can be done about it (D243),
/// or opens the conversation when that is all there is to do.
struct MenuRow: View {
    let title: String
    var detail: String?
    var amount: String?
    var note: MenuRowNote?
    var isBusy = false
    /// Opening the conversation comes after these.
    let actions: [LineAction]
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        if actions.isEmpty {
            Button { onOpen() } label: { words }
                .buttonStyle(.plain)
                .disabled(isBusy)
        } else {
            Menu {
                LineActionButtons(actions: actions)
                Button(AppStrings.translate(appLocale, "payments.openConversation")) { onOpen() }
            } label: {
                words
            }
            .buttonStyle(.plain)
            .disabled(isBusy)
        }
    }

    /// Two lines of their own, so a long note never cuts the name or number above it.
    private var words: some View {
        let isLarge = textSize.isAccessibilitySize
        let line = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(spacing: 8))
        return VStack(alignment: .leading, spacing: 2) {
            line {
                HStack(spacing: 4) {
                    Text(title).lineLimit(isLarge ? nil : 1)
                    if !actions.isEmpty {
                        Image(systemName: "chevron.down")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .foregroundStyle(BrandColor.muted600)
                            .accessibilityHidden(true)
                    }
                }
                if !isLarge { Spacer(minLength: 0) }
                if let amount { Text(amount).monospacedDigit().fixedSize() }
            }
            .font(.golos(13.5, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            line {
                if let detail { Text(detail).lineLimit(isLarge ? nil : 1) }
                if !isLarge { Spacer(minLength: 0) }
                if let note { latest(note) }
            }
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }

    private func latest(_ note: MenuRowNote) -> some View {
        HStack(spacing: 3) {
            if let symbol = note.symbol {
                Image(systemName: symbol).accessibilityHidden(true)
            }
            Text(note.text)
        }
        .foregroundStyle(note.color)
        .fixedSize(horizontal: !textSize.isAccessibilitySize, vertical: true)
    }
}

/// What has happened since it went out. The sign keeps it from reading as a date.
struct MenuRowNote {
    let text: String
    var symbol: String?
    var color = BrandColor.muted600
}

/// The name on a row, or the number for somebody without one.
func menuRowName(_ name: String?, _ phone: String?) -> String? {
    if let name, !name.isBlank { return name }
    return phone.map(formatPhone)
}

/// A list that shows fewer than it holds says how many (#306).
struct ShowAllRow: View {
    let count: Int
    let onPress: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        RestRow(
            label: AppStrings.translate(appLocale, "quotes.showAll", ["count": String(count)]),
            symbol: "chevron.down",
            onPress: onPress
        )
    }
}

/// Where the rest of a list is.
struct SeeAllRow: View {
    let label: String
    let onPress: @MainActor () -> Void

    var body: some View {
        RestRow(label: label, symbol: "chevron.right", onPress: onPress)
    }
}

private struct RestRow: View {
    let label: String
    let symbol: String
    let onPress: @MainActor () -> Void

    var body: some View {
        RowDivider()
        Button(action: onPress) {
            HStack(spacing: 4) {
                Text(label)
                    .font(.golos(13.5))
                    .multilineTextAlignment(.leading)
                Image(systemName: symbol)
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityHidden(true)
            }
            .foregroundStyle(BrandColor.muted600)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
