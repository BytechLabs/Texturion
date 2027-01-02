import SwiftUI

/// The text that lets a customer pick when to come (D277). It is shown as they will read it,
/// and pressing a time in it changes that time.
struct OfferTimesView: View {
    let model: OfferTimesModel
    /// It went out. Gets what to say about it.
    let onSent: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                heading
                if model.isWaiting {
                    ListSkeleton(rows: 4, inset: 0)
                } else {
                    if !model.rows.isEmpty { message }
                    failure
                    if model.canAdd { addButton }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
        }
        .disabled(model.isSending)
        .safeAreaInset(edge: .bottom, spacing: 0) { sendBar }
        .background(BrandColor.canvas.ignoresSafeArea())
        .tint(BrandColor.olive)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(model.isSending)
        .task(id: model.ask) { await model.load() }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// The same sentence with the customer's name, when it is known.
    private func named(_ key: String) -> String {
        model.customer.map { text(key, ["name": $0]) } ?? text(key + "Customer")
    }

    // MARK: - What it is about

    private var heading: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(named("contactsTasks.offerTitle"))
                .font(.golos(20, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
                .accessibilityHint(text("contactsTasks.offerAria"))
            Text(([model.task.title] + crew).joined(separator: ", "))
                .font(.golos(15))
                .foregroundStyle(BrandColor.muted600)
        }
        .multilineTextAlignment(.leading)
    }

    private var crew: [String] {
        model.people.map { model.week.person($0)?.shownName(locale: appLocale) ?? text("contactsTasks.teammate") }
    }

    // MARK: - The text

    private var message: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let question = model.question {
                Text(question)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
            }
            ForEach(model.rows) { row in
                OfferedTimeRow(model: model, row: row)
            }
        }
        .font(.golos(15))
        .foregroundStyle(BrandColor.ink)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    @ViewBuilder
    private var failure: some View {
        switch model.failure {
        case .refused(let message): InlineError(message)
        case .notLoaded(let message): LoadError(message: message, variant: .inline) { model.retry() }
        case nil: EmptyView()
        }
    }

    private var addButton: some View {
        Button { model.add() } label: {
            TaskAddLabel(title: text("contactsTasks.offerAdd"), icon: "plus")
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
    }

    // MARK: - Sending it

    private var sendBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            InlineError(model.sendFailure)
            Text(text("contactsTasks.offerBooks"))
                .font(.golos(14))
                .foregroundStyle(BrandColor.ink)
            Button(action: send) {
                Text(named("contactsTasks.offerSend"))
                    .font(.golos(16, weight: .semibold))
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.filled)
            .disabled(!model.isReady)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(BrandColor.canvas)
    }

    private func send() {
        Task {
            if await model.send() { onSent(named("contactsTasks.offerSent")) }
        }
    }
}

/// One time in the text. Pressing it opens what can be changed about it.
private struct OfferedTimeRow: View {
    let model: OfferTimesModel
    let row: OfferTimesModel.Row

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    private var isOpen: Bool { model.openId == row.id }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { model.toggle(row.id) } label: { line }
                .buttonStyle(.plain)
            if isOpen { fields }
        }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var line: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(words.withWholeHours).monospacedDigit()
                if let warning { PlannerWarningRow(text: warning) }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.down")
                .font(.scaled(IconSize.small, weight: .medium))
                .foregroundStyle(BrandColor.muted600)
                .rotationEffect(.degrees(isOpen ? 180 : 0))
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }

    /// Somebody isn't free, or it is after the day the task is due.
    private var warning: String? {
        row.isBusy ? text("contactsTasks.offerBusy") : model.pastDue(row)?.text(locale: appLocale)
    }

    /// Its line of the text. When the server refused these times there is none, and it still has to be found.
    private var words: String {
        let number = "\(model.number(of: row)):"
        guard row.time.isFilledIn else { return number }
        if let line = row.line { return line }
        let day = TimestampFormat.weekdayDate(
            PlannerClock.day(row.time.date), includeYear: false, locale: appLocale, timeZone: .gmt
        )
        let times = TimestampFormat.clockRange(
            wallClockDate(row.time.start), wallClockDate(row.time.end), locale: appLocale, timeZone: .gmt
        )
        return "\(number) \(day), \(times)"
    }

    private var fields: some View {
        VStack(alignment: .leading, spacing: 12) {
            dayPicker
            // Under each other when large text leaves no room beside.
            WrappingRows(spacing: 20, lineSpacing: 12) {
                WallClockField(label: text("contactsTasks.planFrom"), value: row.time.start) {
                    model.setStart(row.id, to: $0)
                }
                WallClockField(label: text("contactsTasks.planTo"), value: row.time.end) { end in
                    model.change(row.id) { $0.end = end }
                }
            }
            // The muted grey is too faint on the text's own colour in dark.
            ZoneLine(zone: workspaceZone, color: BrandColor.ink)
            if model.canRemove {
                Button { model.remove(row.id) } label: {
                    TaskAddLabel(title: text("contactsTasks.offerRemove"), icon: "xmark")
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .frame(minHeight: 44)
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 4)
        .padding(.bottom, 10)
    }

    private var dayPicker: some View {
        DatePicker(
            text("contactsTasks.offerDay"),
            selection: Binding(
                get: { PlannerClock.day(row.time.date) },
                set: { picked in model.change(row.id) { $0.date = PlannerClock.key(picked) } }
            ),
            in: PlannerClock.day(model.week.today)...,
            displayedComponents: .date
        )
        .font(.golos(13, weight: .medium))
        .foregroundStyle(BrandColor.ink)
        .environment(\.timeZone, .gmt)
        .environment(\.locale, Locale(identifier: appLocale))
        .frame(minHeight: 44)
    }
}
