import SwiftUI

/// "2026-03" → "Mar".
private func monthLabel(_ month: String, locale: String) -> String {
    let parts = month.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 2,
          let date = Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: 1))
    else { return month }
    return TimestampFormat.shortMonth(date, locale: locale)
}

/// The settings the search finds behind "Show the numbers", so arriving at one unfolds them.
private let numberAnchors: Set<String> = [
    "usage-this-period", "usage-lou", "usage-history", "usage-counting",
]

private let minCapMultiplier = 1.0

private func plain(_ line: String) -> TimedText { TimedText(visible: line, spoken: line) }

/// Usage: whether the period is within fair use, whether texts are landing, and where sending
/// pauses. #178: usage is never a wall, so there are no meters, and the raw numbers stay folded
/// away for the owner.
@MainActor
struct UsageSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var state: LoadState<Usage> = .loading
    @State private var refreshKey = 0

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            switch state {
            case .loading:
                SettingsCard { ListSkeleton(rows: 3, lines: 1, inset: 0) }
            case .failed(let message):
                LoadError(message: message) { refreshKey += 1 }
                    .frame(height: 200)
            case .ready(let usage):
                if company.plan == nil || usage.included_segments == 0 {
                    SettingsCard {
                        Text(AppStrings.translate(appLocale, "settingsMore.usageNone"))
                            .font(.golos(15))
                            .foregroundStyle(BrandColor.muted600)
                            .padding(.vertical, 10)
                    }
                } else {
                    PeriodUsage(scope: scope, company: company, usage: usage) { updated in
                        onCompanyUpdated(updated)
                        // The pause point is on the usage reading too.
                        refreshKey += 1
                    }
                }
            }
        }
        .task(id: "\(scope.companyId)|\(appLocale)|\(refreshKey)") {
            let locale = appLocale
            if case .ready = state {} else {
                state = .loading
                if let cached: Usage = await scope.repo.api.cachedGet(
                    "/v1/usage", query: ["lang": locale], companyId: scope.companyId
                ), !Task.isCancelled {
                    state = .ready(cached)
                }
            }
            guard !Task.isCancelled else { return }
            do {
                let usage = try await scope.repo.usage(scope.companyId, locale: locale)
                guard !Task.isCancelled else { return }
                state = .ready(usage)
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled else { return }
                if case .ready = state, (error as? ApiError)?.invalidatesOfflineReads != true { return }
                state = .failed(error.userMessage)
            }
        }
    }
}

@MainActor
private struct PeriodUsage: View {
    let scope: SettingsScope
    let company: CompanyView
    let usage: Usage
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var isCapOpen = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var isOwner: Bool { SettingsRoleGate.canChangeOverageCap(scope.role) }
    private var openCap: (@MainActor () -> Void)? {
        guard isOwner else { return nil }
        return { isCapOpen = true }
    }
    private var canRaise: Bool {
        isOwner && normalizeCapMultiplier(company.overageCapMultiplier) < maxCapMultiplier
    }

    var body: some View {
        if usage.status == UsageStatus.capped {
            CapNotice(usage: usage, canRaise: canRaise) { isCapOpen = true }
        }

        SettingsCard {
            FairUseRow(usage: usage)
            DeliveryRow(usage: usage)
            Divider()
            SettingsRowAnchor(anchor: "spending-cap") {
                ItemRow(
                    title: t("settingsMore.usagePausesAt"),
                    detail: isOwner ? nil : plain(t("settingsMore.usageOnlyOwnerCap")),
                    value: t(
                        "settingsMore.usageMessagesCount",
                        ["count": groupDigits(messageCap(usage).cap, locale: appLocale)]
                    ),
                    onOpen: openCap
                )
            }
        }
        .sheet(isPresented: $isCapOpen) {
            CapSheet(scope: scope, company: company, usage: usage) { updated in
                isCapOpen = false
                onCompanyUpdated(updated)
            }
        }

        if UsageExport.isAvailable(to: scope.role) {
            SettingsCard {
                SettingsRowAnchor(anchor: "usage-export") { UsageExportRow(scope: scope) }
                if isOwner {
                    Divider()
                    UsageNumbers(usage: usage)
                }
            }
        }
    }
}

/// #178: where this period stands, in words and never as a meter. Figures show only once usage
/// runs past what the plan covers.
private struct FairUseRow: View {
    let usage: Usage

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func digits(_ value: Int) -> String { groupDigits(value, locale: appLocale) }

    private var isPast: Bool {
        usage.used_segments > usage.included_segments
            || (usage.voice.included_minutes > 0 && usage.voice.used_minutes > usage.voice.included_minutes)
    }

    private var detail: String {
        var sentences = hotMeters(usage).map { meter in
            switch meter {
            case .messages:
                t(
                    "settingsMore.usageMessagesUsed",
                    ["used": digits(usage.used_segments), "included": digits(usage.included_segments)]
                )
            case .calling:
                t(
                    "settingsMore.usageMinutesUsed",
                    [
                        "used": digits(usage.voice.used_minutes),
                        "included": digits(usage.voice.included_minutes),
                    ]
                )
            }
        }
        let amount = usage.overage_projection.projected_overage_cents
        if amount > 0 {
            sentences.append(
                t("settingsMore.usageExtraByEnd", ["amount": formatCents(amount, locale: appLocale)])
            )
        }
        return sentences.joined(separator: " ")
    }

    var body: some View {
        if usage.status == UsageStatus.pacing || usage.status == UsageStatus.capped {
            ItemRow(
                title: t(isPast ? "settingsMore.usagePastPlan" : "settingsMore.usageOnPacePast"),
                detail: plain(detail),
                detailLines: 4,
                onOpen: { openExternal(fairUseUrl) },
                leading: {
                    // The notice above a paused period already has the triangle.
                    if usage.status == UsageStatus.pacing {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.scaled(IconSize.small))
                            .foregroundStyle(BrandColor.overdueAmber)
                            .accessibilityHidden(true)
                    }
                },
                sign: { EmptyView() }
            )
        } else {
            ItemRow(title: t("settingsMore.usageWithinFairUse"), onOpen: { openExternal(fairUseUrl) })
        }
    }
}

/// What stopped at the spending cap, or is about to, and the one thing to do.
private struct CapNotice: View {
    let usage: Usage
    let canRaise: Bool
    let onRaise: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var areTextsPaused: Bool { messageCap(usage).isReached }
    private var areCallsPaused: Bool { minuteCap(usage)?.isReached ?? false }

    private var pausedText: String {
        let key = if !areCallsPaused {
            "settingsMore.usagePausedTexts"
        } else if !areTextsPaused {
            "settingsMore.usagePausedCalls"
        } else {
            "settingsMore.usagePausedBoth"
        }
        let end = parseWireTimestamp(usage.period_end) ?? Date()
        return t(key, ["date": TimestampFormat.monthAndDay(end, locale: appLocale)])
    }

    private var nearText: String {
        let messages = messageCap(usage)
        var key = "settingsMore.usageNearCapMessages"
        var near = messages
        if let minutes = minuteCap(usage), minutes.share > messages.share {
            key = "settingsMore.usageNearCapMinutes"
            near = minutes
        }
        return t(
            key,
            [
                "used": groupDigits(near.used, locale: appLocale),
                "cap": groupDigits(near.cap, locale: appLocale),
            ]
        )
    }

    var body: some View {
        let isPaused = areTextsPaused || areCallsPaused
        AttentionNotice(isPaused ? pausedText : nearText, hasButtons: canRaise) {
            if isPaused {
                Button(t("settingsMore.usageRaiseCap")) { onRaise() }.buttonStyle(.filled)
            } else {
                Button(t("settingsMore.usageRaiseCap")) { onRaise() }.buttonStyle(.secondary)
            }
        }
    }
}

/// Catalogue key for a destination bucket's human name.
private func countryLabelKey(_ code: String) -> String {
    switch code {
    case "US": "settingsMore.countryUs"
    case "CA": "settingsMore.countryCa"
    default: "settingsMore.countryElsewhere"
    }
}

/// #426: whether texts are landing. Counts, not a rate: a few texts a week make one disconnected
/// number look like a problem. Unfolds per country only when there is more than one.
private struct DeliveryRow: View {
    let usage: Usage

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func digits(_ value: Int) -> String { groupDigits(value, locale: appLocale) }

    private func detail(_ delivery: UsageDelivery) -> TimedText? {
        var parts: [String] = []
        if delivery.failed > 0 {
            parts.append(t("settingsMore.usageNotDelivered", ["count": digits(delivery.failed)]))
        }
        if delivery.pending > 0 {
            parts.append(t("settingsMore.usageOnTheWay", ["count": digits(delivery.pending)]))
        }
        return parts.isEmpty ? nil : plain(parts.joined(separator: ", "))
    }

    private func figure(_ row: UsageDeliveryCountry) -> String {
        guard let rate = row.rate else {
            return t(
                "settingsMore.deliveryCounts",
                ["delivered": digits(row.delivered), "total": digits(row.delivered + row.failed)]
            )
        }
        return t("settingsMore.deliveryPercent", ["percent": "\(Int((rate * 100).rounded()))"])
    }

    private func countries(_ delivery: UsageDelivery) -> [UsageDeliveryCountry] {
        let used = delivery.by_country.filter { $0.delivered + $0.failed + $0.pending > 0 }
        return used.count > 1 ? used : []
    }

    var body: some View {
        if let delivery = usage.delivery,
           delivery.delivered + delivery.failed + delivery.pending > 0 {
            Divider()
            SettingsRowAnchor(anchor: "usage-delivery") {
                if countries(delivery).isEmpty {
                    row(delivery)
                } else {
                    row(delivery, isExpanded: isOpen) { isOpen.toggle() }
                    if isOpen { perCountry(delivery) }
                }
            }
        }
    }

    private func row(
        _ delivery: UsageDelivery,
        isExpanded: Bool? = nil,
        onOpen: (@MainActor () -> Void)? = nil
    ) -> some View {
        ItemRow(
            title: t("settingsMore.usageDelivered"),
            detail: detail(delivery),
            value: digits(delivery.delivered),
            isExpanded: isExpanded,
            onOpen: onOpen
        )
    }

    private func perCountry(_ delivery: UsageDelivery) -> some View {
        VStack(spacing: 6) {
            ForEach(countries(delivery), id: \.country) { country in
                FigureLine(label: t(countryLabelKey(country.country)), figure: figure(country))
            }
        }
        .padding(.bottom, 10)
    }
}

/// A small label and its figure, for the lines under an open row.
private struct FigureLine: View {
    let label: String
    let figure: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
            Spacer(minLength: 0)
            Text(figure)
                .fixedSize(horizontal: true, vertical: false)
        }
        .font(.golos(12.5))
        .foregroundStyle(BrandColor.muted600)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Spending cap

/// The spending cap, opened from its row. Moving the slider shows where sending would pause;
/// nothing is saved until "Save cap", because this is money.
@MainActor
private struct CapSheet: View {
    let scope: SettingsScope
    let company: CompanyView
    let usage: Usage
    let onSaved: @MainActor (CompanyView) -> Void

    @State private var proposed: Double
    @State private var isSaving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private let current: Double

    init(
        scope: SettingsScope,
        company: CompanyView,
        usage: Usage,
        onSaved: @escaping @MainActor (CompanyView) -> Void
    ) {
        self.scope = scope
        self.company = company
        self.usage = usage
        self.onSaved = onSaved
        current = normalizeCapMultiplier(company.overageCapMultiplier)
        _proposed = State(initialValue: current)
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func digits(at multiplier: Double) -> String {
        groupDigits(
            capSegments(includedSegments: usage.included_segments, multiplier: multiplier), locale: appLocale
        )
    }

    private func messages(at multiplier: Double) -> String {
        t("settingsMore.usageMessagesCount", ["count": digits(at: multiplier)])
    }

    private var summary: String {
        describeCapChange(
            current: current, next: proposed, includedSegments: usage.included_segments, locale: appLocale
        ).summary
    }

    var body: some View {
        SettingSheet(title: t("settingsMore.spendingCap"), message: t("settingsMore.usageCapNote")) {
            ReadOnlyLine(t("settingsMore.usagePausesAt"))
            Text(messages(at: proposed))
                .font(.golos(26, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            if usage.voice.cap_minutes != nil {
                let minutes = capSegments(
                    includedSegments: usage.voice.included_minutes, multiplier: proposed
                )
                ReadOnlyLine(
                    t("settingsMore.usageCallsPauseAt", ["count": groupDigits(minutes, locale: appLocale)])
                )
            }

            // Half steps: fine enough to land where you want, coarse enough for a thumb.
            Slider(value: $proposed, in: minCapMultiplier...maxCapMultiplier, step: 0.5)
                .tint(BrandColor.accentMark)
                .disabled(isSaving)
                .accessibilityLabel(t("settingsMore.usagePausesAt"))
                .accessibilityValue(messages(at: proposed))
                .padding(.top, 12)
            HStack {
                ReadOnlyLine(digits(at: minCapMultiplier))
                Spacer()
                ReadOnlyLine(digits(at: maxCapMultiplier))
            }

            if !summary.isEmpty {
                Text(summary)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 12)
            }
            SettingChoiceNote(
                scope: scope,
                settingKey: "overage_cap_multiplier",
                current: company.overage_cap_multiplier ?? .null,
                defaultLabel: messages(at: 3)
            )
            CallEffectNote(scope: scope, reason: "over_cap")
            InlineError(error)
            Button(isSaving ? t("common.saving") : t("settingsMore.saveCap")) { save() }
                .buttonStyle(.filled)
                .disabled(isSaving || proposed == current)
                .padding(.top, 16)
        }
    }

    private func save() {
        isSaving = true
        error = nil
        let next = proposed
        let saved = t("settingsMore.usageCapSaved", ["count": digits(at: next)])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object(["overage_cap_multiplier": .number(next)])
                )
                scope.showMessage(saved)
                onSaved(updated)
            } catch {
                self.error = error.userMessage
            }
            isSaving = false
        }
    }
}

// MARK: - The numbers

/// #178: every raw number lives here, for the owner, folded away on arrival.
private struct UsageNumbers: View {
    let usage: Usage

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale
    @Environment(\.settingsAnchor) private var target

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var periodTitle: String {
        guard let start = parseWireTimestamp(usage.period_start),
              let end = parseWireTimestamp(usage.period_end)
        else { return t("settingsMore.usageThisPeriod") }
        return t(
            "settingsMore.usagePeriodRange",
            [
                "start": TimestampFormat.shortDate(start, locale: appLocale),
                "end": TimestampFormat.shortDate(end, locale: appLocale),
            ]
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ItemRow(title: t("settingsMore.showNumbers"), isExpanded: isOpen, onOpen: { isOpen.toggle() })
            if isOpen {
                NumbersSection(anchor: "usage-this-period", title: periodTitle) {
                    PeriodNumbers(usage: usage)
                    StorageLines(storage: usage.storage)
                        .padding(.top, 10)
                }
                if !usage.ai.isEmpty {
                    NumbersSection(anchor: "usage-lou", title: t("settingsMore.louThisMonth")) {
                        AiUsageBars(features: usage.ai)
                    }
                }
                if !usage.history.isEmpty {
                    NumbersSection(anchor: "usage-history", title: t("settingsMore.lastSixMonths")) {
                        HistoryBars(history: usage.history)
                    }
                }
                NumbersSection(anchor: "usage-counting", title: t("settingsMore.howCounted")) {
                    ReadOnlyLine(t("settingsMore.usageCounting"))
                }
            }
        }
        .onChange(of: target, initial: true) { _, anchor in
            if let anchor, numberAnchors.contains(anchor) { isOpen = true }
        }
    }
}

private struct NumbersSection<Content: View>: View {
    let anchor: String
    let title: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        SettingsRowAnchor(anchor: anchor) {
            Text(title)
                .font(.golos(14, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 14)
                .padding(.bottom, 6)
            content()
        }
        .padding(.bottom, 10)
    }
}

private struct PeriodNumbers: View {
    let usage: Usage

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func digits(_ value: Int) -> String { groupDigits(value, locale: appLocale) }

    private func ofIncluded(_ used: Int, _ included: Int) -> String {
        t("settingsMore.usageOfIncluded", ["used": digits(used), "included": digits(included)])
    }

    var body: some View {
        let voice = usage.voice
        ItemRow(
            title: t("settingsMore.usageSent"),
            value: ofIncluded(usage.used_segments, usage.included_segments)
        )
        if usage.overage_segments > 0 {
            Divider()
            ItemRow(
                title: t("settingsMore.usageExtraMessages"),
                detail: plain(digits(usage.overage_segments)),
                value: formatCents(usage.projected_overage_cents, locale: appLocale)
            )
        }
        if usage.inbound_segments > 0 {
            Divider()
            ItemRow(
                title: t("settingsMore.usageReceived"),
                detail: plain(t("settingsMore.usageAlwaysFree")),
                value: digits(usage.inbound_segments)
            )
        }
        if voice.included_minutes > 0 {
            Divider()
            ItemRow(
                title: t("settingsMore.usageCallingMinutes"),
                detail: voice.overage_billed ? plain(t("settingsMore.usageExtraMinutesRate")) : nil,
                value: ofIncluded(voice.used_minutes, voice.included_minutes)
            )
        }
        if voice.overage_billed && voice.overage_minutes > 0 {
            Divider()
            ItemRow(
                title: t("settingsMore.usageExtraMinutes"),
                detail: plain(digits(voice.overage_minutes)),
                value: formatCents(voice.projected_overage_cents, locale: appLocale)
            )
        }
        if let cap = voice.cap_minutes {
            Divider()
            ItemRow(
                title: t("settingsMore.usageCallingPausesAt"),
                value: t("settingsMore.usageMinutesCount", ["count": digits(cap)])
            )
        }
    }
}

/// Every kind is named, with a catch-all only for what is unaccounted for. Not a meter: storage
/// is free.
private struct StorageLines: View {
    let storage: UsageStorage

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var rows: [(key: String, bytes: Int)] {
        let rows: [(key: String, bytes: Int)] = [
            ("settingsMore.storageReceived", storage.received_media_bytes),
            ("settingsMore.storageSent", storage.sent_media_bytes),
            ("settingsMore.storageNotes", storage.attachments_bytes),
            ("settingsMore.storageVoicemail", storage.voicemail_bytes),
            ("settingsMore.storageOther", storage.other_bytes),
        ]
        return rows.filter { $0.bytes > 0 || $0.key != "settingsMore.storageOther" }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ReadOnlyLine(t("settingsMore.storedFree", ["size": formatBytes(storage.totalStored)]))
            ForEach(rows, id: \.key) { row in
                FigureLine(label: t(row.key), figure: formatBytes(row.bytes))
            }
        }
    }
}

/// What Lou has done this month, per feature.
///
/// These limits were enforced server-side and shown nowhere: a crew reached one
/// mid-sentence, got a message saying that one thing had stopped, and had no
/// way to have seen it coming. Unlike storage this IS a meter, because an AI
/// limit is a hard stop rather than a fair-use line.
private struct AiUsageBars: View {
    let features: [AiFeatureUsage]

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// Nil rather than zeroes: a skill used 40 times with nothing recorded says nothing about
    /// how good its work was. The labels come from the server, in the reader's language.
    private func outcomeLine(_ feature: AiFeatureUsage) -> String? {
        guard feature.enabled, feature.outcomesRecorded > 0 else { return nil }
        return feature.outcomes.map { "\($0.count) \($0.label)" }.joined(separator: ", ")
    }

    private func name(_ feature: AiFeatureUsage) -> String {
        if let skill = louSkills[feature.key] { return t(skill.name) }
        return feature.label.prefix(1).uppercased() + feature.label.dropFirst()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(features) { feature in
                let pct = feature.cap > 0
                    ? min(100, Int((Double(feature.used) / Double(feature.cap)) * 100))
                    : 0
                // Say it before it bites, where the number already lives.
                let nearCap = feature.enabled && pct >= 80
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(name(feature))
                        Spacer(minLength: 0)
                        Text(
                            feature.enabled
                                ? t(
                                    "settingsMore.usedOfCap",
                                    [
                                        "used": groupDigits(feature.used, locale: appLocale),
                                        "cap": groupDigits(feature.cap, locale: appLocale),
                                    ]
                                )
                                : t("settingsMore.off")
                        )
                        .fixedSize(horizontal: true, vertical: false)
                    }
                    .font(.golos(12.5))
                    .foregroundStyle(BrandColor.muted600)
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Capsule().fill(BrandColor.inset)
                            Capsule()
                                .fill(nearCap ? BrandColor.overdueAmber : BrandColor.accentMark)
                                .frame(
                                    width: geo.size.width
                                        * (feature.enabled ? CGFloat(pct) / 100 : 0)
                                )
                        }
                    }
                    .frame(height: 6)
                    if nearCap {
                        Text(t("settingsMore.aiNearLimit"))
                            .font(.golos(12))
                            .foregroundStyle(BrandColor.overdueAmber)
                    }
                    if let line = outcomeLine(feature) {
                        Text(line)
                            .font(.golos(12))
                            .foregroundStyle(BrandColor.muted600)
                    }
                }
            }
        }
    }
}

private struct HistoryBars: View {
    let history: [UsageMonth]

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let months = Array(history.suffix(6))
        let maxSegments = max(months.map(\.segments).max() ?? 1, 1)
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .bottom, spacing: 14) {
                ForEach(Array(months.enumerated()), id: \.element.month) { index, month in
                    VStack(spacing: 2) {
                        Spacer(minLength: 0)
                        Text(groupDigits(month.segments, locale: appLocale))
                            .font(.golos(11))
                            .foregroundStyle(.secondary)
                        let fraction = min(max(Double(month.segments) / Double(maxSegments), 0.02), 1)
                        UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4)
                            .fill(BrandColor.accentMark.opacity(index == months.count - 1 ? 1 : 0.45))
                            .frame(width: 30, height: CGFloat(fraction) * 84)
                        Text(monthLabel(month.month, locale: appLocale))
                            .font(.golos(11))
                            .foregroundStyle(.secondary)
                    }
                    .frame(height: 120, alignment: .bottom)
                }
            }
        }
    }
}
