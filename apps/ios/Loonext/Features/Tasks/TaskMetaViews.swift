import SwiftUI

/// #693: the small marks a task row wears, and the chip its pickers are made of.
///
/// Zen of Clarity: a row shows a mark only when it says something. A normal
/// priority, an empty label list and a task that does not repeat draw nothing,
/// so the exceptions stand out.

// MARK: - Marks on rows

extension TaskPriority {
    /// Urgent looks the same on a task as on a conversation.
    var symbol: String { self == .urgent ? "exclamationmark.triangle" : "flag" }
    var ink: Color { self == .urgent ? BrandColor.destructive : BrandColor.overdueAmber }
}

/// "High" / "Urgent" with its sign, in a label colour (never a fill, so it reads
/// in both themes). Low, normal and none draw nothing.
struct TaskPriorityMark: View {
    let priority: TaskPriority
    /// On a coloured row, the row's own.
    var ink: Color?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if priority.isFlagged {
            HStack(spacing: 3) {
                Image(systemName: priority.symbol)
                    .font(.scaled(IconSize.small, weight: .semibold))
                Text(AppStrings.translate(appLocale, priority.labelKey))
                    .font(.golos(11, weight: .semibold))
            }
            .foregroundStyle(ink ?? priority.ink)
            .accessibilityElement(children: .combine)
        }
    }
}

/// The repeat glyph. Spoken as "Repeating task" so the row says what the icon
/// means.
struct TaskRepeatMark: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Image(systemName: "repeat")
            .font(.scaled(IconSize.small, weight: .semibold))
            .foregroundStyle(BrandColor.muted500)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.repeatingTask"))
    }
}

/// Up to `limit` label chips, then "+N" for the rest.
struct TaskLabelChips: View {
    let labels: [TaskLabel]
    var limit: Int = 2

    var body: some View {
        if !labels.isEmpty {
            HStack(spacing: 4) {
                ForEach(Array(labels.prefix(limit)), id: \.id) { label in
                    chip(label.name)
                }
                if labels.count > limit {
                    chip("+\(labels.count - limit)")
                }
            }
        }
    }

    private func chip(_ text: String) -> some View {
        Text(text)
            .font(.golos(10.5, weight: .medium))
            .foregroundStyle(BrandColor.muted700)
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.vertical, 2)
            .background(BrandColor.inset, in: Capsule())
    }
}

/// Every mark a task has earned, for the row to lay out beside its date and place.
struct TaskRowBadges: View {
    let task: TaskItem
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        TaskPriorityMark(priority: task.priorityValue)
        if taskShowsRepeatIcon(task.repeatRule) { TaskRepeatMark() }
        TaskLabelChips(labels: task.labelList)
        if task.calendar_hold == true {
            Text(AppStrings.translate(appLocale, "contactsTasks.calendarHold"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted700)
        }
    }
}

/// What is out of the ordinary about a visit: it comes after the due date, or the customer confirmed it.
struct VisitSign: View {
    let row: DatedTask
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let due = row.dueBeforeVisit {
            Image(systemName: "exclamationmark.triangle")
                .foregroundStyle(BrandColor.overdueAmber)
                .accessibilityLabel(PlannerWarning(reason: "due", due: due).text(locale: appLocale) ?? "")
        } else if row.task.confirmed_at != nil {
            Image(systemName: "calendar.badge.checkmark")
                .foregroundStyle(BrandColor.olive)
                .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.confirmed"))
        }
    }
}

// MARK: - Pickers

/// A pill that is on or off, 44pt tall: the chip every #693 picker uses.
struct TaskChoiceChip: View {
    let title: String
    let selected: Bool
    var enabled: Bool = true
    /// Said after the title, and shown as `noteSymbol`.
    var note: String?
    var noteSymbol: String?
    let onTap: @MainActor () -> Void

    var body: some View {
        // #726: chosen is a fill AND a check, so a lone chip is never the answer.
        ChoiceChip(
            label: title,
            chosen: selected,
            disabled: !enabled,
            note: note,
            noteSymbol: noteSymbol,
            minHeight: 44,
            action: onTap
        )
        .opacity(enabled ? 1 : 0.5)
    }
}
