import Observation
import SwiftUI

/// D317: nothing texts a customer until somebody has read it and pressed Send. Whatever
/// changes tasks is answered with the texts it would send, and they are asked about here, in
/// one question however many customers there are. Without an answer nothing goes, and each
/// text waits in its conversation.
///
/// The question belongs to no screen, so it stays when the one the change was made on goes.
/// `appNotices` draws it. Web twin: `components/tasks/ask-to-text.tsx`.
@MainActor
@Observable
final class AskToText {
    static let shared = AskToText()

    private(set) var question: TextQuestion?
    private(set) var isBusy = false
    /// Goes up when a text is asked about or answered, so what lists the waiting ones reads them again.
    private(set) var answers = 0
    /// The tasks whose text goes now, from the last answer. They say so before they are read again.
    private(set) var told: Set<String> = []
    /// A text is being written again.
    private(set) var isFetching = false
    /// Where the question starts on the screen, for the notices that stand above it.
    var top: CGFloat?

    /// Something changed `tasks`: a text about how one of them was before is no longer asked
    /// about. `done` says what happened and takes it back, and is an ordinary notice when no
    /// customer has to know. Somebody who opted out is only named, because no text reaches them.
    func changed(
        tasks: [String], offers: [TextOffer]?, done: ThreadNotice? = nil, api: ApiClient, companyId: String
    ) {
        let optedOut = (offers ?? []).filter { $0.opted_out == true }
        let offers = (offers ?? []).filter { $0.opted_out != true }
        let locale = UiLocaleStore.shared.resolved
        var asked = question?.companyId == companyId ? question : nil
        asked?.drop(tasks: tasks + (offers + optedOut).compactMap(\.task_id), ids: offers.map(\.id))
        if !offers.isEmpty, asked == nil { asked = TextQuestion(companyId: companyId, api: api, offers: []) }
        asked?.offers += offers
        if !offers.isEmpty { asked?.optedOut += optedOut }
        asked?.done = offers.isEmpty ? nil : done
        show(asked)
        if !offers.isEmpty {
            wasAnswered()
            announce()
        } else if let missed = TextQuestion.whoOptedOut(optedOut, locale) {
            guard let done else { return AppRouter.shared.say(missed) }
            AppRouter.shared.notice = done.adding(missed)
        } else if let done {
            AppRouter.shared.notice = done
        }
    }

    private func show(_ asked: TextQuestion?) {
        question = asked?.offers.isEmpty == false ? asked : nil
        if question == nil { top = nil }
    }

    private func announce() {
        guard let question else { return }
        let said = [question.done?.text, question.title(UiLocaleStore.shared.resolved)].compactMap(\.self)
        AccessibilityNotification.Announcement(said.joined(separator: " ")).post()
    }

    /// Swiped away is no answer: the texts stay where they are, in their conversations.
    func close() { show(nil) }

    /// Takes the change back, and with it the question.
    func undo() {
        let done = question?.done
        close()
        done?.action?()
    }

    /// Somebody is being asked right now about the text for this task, so nothing else asks as well.
    func isAbout(_ taskId: String) -> Bool { question?.offers.contains { $0.task_id == taskId } == true }

    /// Brings back the text with the time a visit has now, for a customer who still expects the old one (D313).
    func tellThem(_ taskId: String, api: ApiClient, companyId: String) async {
        guard !isFetching else { return }
        isFetching = true
        defer { isFetching = false }
        do {
            let offers = try await MessagingRepository(api: api).offerLateText(companyId: companyId, taskId: taskId)
            changed(tasks: [taskId], offers: offers, api: api, companyId: companyId)
            // Somebody told them in the meantime, and whatever asked reads that.
            if offers.isEmpty { wasAnswered() }
        } catch {
            AppRouter.shared.say(error.userMessage)
        }
    }

    /// These have an answer. Somebody pressed Send for the ones in `sent`.
    func settled(_ ids: [String], sent: [String] = []) {
        let told = question?.offers.filter { sent.contains($0.id) }.compactMap(\.task_id) ?? []
        question?.drop(ids: ids)
        show(question)
        wasAnswered(told: told)
    }

    private func wasAnswered(told: [String] = []) {
        self.told = Set(told)
        answers += 1
    }

    func write(_ words: String, for id: String) {
        question?.drafts[id] = String(words.prefix(ScheduledSend.bodyMax))
    }

    func toggle(_ id: String) {
        guard question?.skipped.remove(id) == nil else { return }
        question?.skipped.insert(id)
    }

    /// Shows one customer's whole text among several, or puts it away again.
    func open(_ id: String) {
        let isOpen = question?.opened == id
        question?.opened = isOpen ? nil : id
    }

    /// The ones left out go nowhere.
    func send() async {
        guard let asked = question, asked.canSend else { return }
        let left = asked.offers.map(\.id).filter(asked.skipped.contains)
        await answer(asked, failure: "contactsTasks.askTextFailed") { texts in
            let sent = try await texts.sendOffered(
                companyId: asked.companyId, asked.chosen.map { OfferedText(id: $0.id, body: asked.change(to: $0)) }
            )
            // The others are on their way by now, so this failing leaves these waiting and says nothing.
            if !left.isEmpty { try? await texts.dropOffered(companyId: asked.companyId, left) }
            AppRouter.shared.say(asked.news(sent, locale: UiLocaleStore.shared.resolved))
            return sent.map(\.id)
        }
    }

    func dontSend() async {
        guard let asked = question else { return }
        await answer(asked, failure: "common.somethingWentWrong") {
            try await $0.dropOffered(companyId: asked.companyId, asked.offers.map(\.id))
            return []
        }
    }

    /// The question goes once `work` has gone through, but for what was added to it meanwhile.
    /// It answers with the texts that go now.
    private func answer(
        _ asked: TextQuestion, failure key: String, _ work: @MainActor (MessagingRepository) async throws -> [String]
    ) async {
        guard !isBusy else { return }
        isBusy = true
        question?.failure = nil
        defer { isBusy = false }
        do {
            let sent = try await work(MessagingRepository(api: asked.api))
            settled(asked.offers.map(\.id), sent: sent)
        } catch {
            let failure = AppStrings.translate(UiLocaleStore.shared.resolved, key)
            wasAnswered()
            guard question?.offers.contains(where: { asked.offers.map(\.id).contains($0.id) }) == true else {
                // It was swiped away while it was being sent.
                AppRouter.shared.say(failure)
                return
            }
            question?.failure = failure
            AccessibilityNotification.Announcement(failure).post()
        }
    }
}

/// Every text nobody has answered for, and the change made last.
struct TextQuestion {
    /// It was asked in one workspace, and is answered there.
    let companyId: String
    let api: ApiClient
    var offers: [TextOffer]
    /// Changed with them, but they opted out.
    var optedOut: [TextOffer] = []
    var done: ThreadNotice?
    /// What somebody wrote instead, by text.
    var drafts: [String: String] = [:]
    var skipped: Set<String> = []
    /// Whose text is open to read and change, among several.
    var opened: String?
    var failure: String?

    var one: TextOffer? { offers.count == 1 ? offers[0] : nil }
    var chosen: [TextOffer] { one.map { [$0] } ?? offers.filter { !skipped.contains($0.id) } }
    var canSend: Bool { !chosen.isEmpty && !chosen.contains { words(of: $0).isBlank } }

    /// The same for all of them is said once.
    var sendsAt: String? {
        guard let first = offers.first, offers.allSatisfy({ $0.sends_at == first.sends_at }) else { return nil }
        return first.sends_at
    }

    func words(of offer: TextOffer) -> String { drafts[offer.id] ?? offer.body }

    /// Nil when it goes as it was written.
    func change(to offer: TextOffer) -> String? {
        let words = words(of: offer)
        return words == offer.body ? nil : words
    }

    mutating func drop(tasks: [String] = [], ids: [String]) {
        offers.removeAll { ids.contains($0.id) || $0.task_id.map(tasks.contains) == true }
        optedOut.removeAll { $0.task_id.map(tasks.contains) == true }
    }

    static func whoOptedOut(_ offers: [TextOffer], _ locale: String?) -> String? {
        guard let first = offers.first else { return nil }
        return offers.count == 1
            ? AppStrings.translate(locale, "contactsTasks.askTextOptedOut", ["name": first.name(locale)])
            : AppStrings.translate(locale, "contactsTasks.askTextOptedOutMany", ["count": String(offers.count)])
    }

    func title(_ locale: String?) -> String {
        if let one { return AppStrings.translate(locale, "contactsTasks.askText", ["name": one.name(locale)]) }
        return AppStrings.translate(locale, "contactsTasks.askTextMany", ["count": String(offers.count)])
    }

    /// What to say once it is sent. `sent` misses what a teammate settled first.
    func news(_ sent: [SentText], locale: String?) -> String {
        guard let first = sent.first else { return AppStrings.translate(locale, "contactsTasks.askTextGone") }
        if let sendsAt { return TextOffer.goesOut(sendsAt, "thread.scheduledGoesOut", locale: locale) }
        if sent.count > 1 {
            return AppStrings.translate(locale, "contactsTasks.askTextSendingMany", ["count": String(sent.count)])
        }
        let name = (offers.first { $0.id == first.id } ?? offers[0]).name(locale)
        return AppStrings.translate(locale, "contactsTasks.askTextSending", ["name": name])
    }
}

extension TextOffer {
    func name(_ locale: String?) -> String {
        recipient ?? phone_e164.map(formatPhone) ?? AppStrings.translate(locale, "contactsTasks.planTheCustomer")
    }

    /// "Thu 9 AM": the time it says, on the clock it says it in. Nil when it is about something else.
    func newTime(locale: String?, now: Date = Date(), phone: TimeZone = .current) -> String? {
        guard let visit else { return nil }
        if visit.at == nil, visit.on == nil { return AppStrings.translate(locale, "contactsTasks.askTextOff") }
        let clock = TaskClock(now: now, in: visit.timezone.flatMap(TimeZone.init(identifier:)) ?? .current)
        let at = parseWireTimestamp(visit.at)
        guard let day = at.map(clock.day(of:)) ?? visit.on else { return nil }
        let when = TaskWhen(day: day, at: at, booked: true)
        return formatWhen(when, clock: clock, underHeading: false, locale: locale, phone: phone).capitalizedFirst
    }

    /// "Would go out tomorrow 8 AM". Sent, it "goes out".
    static func goesOut(
        _ at: String, _ key: String = "contactsTasks.askTextWhen", locale: String?, now: Date = Date(),
        zone: TimeZone = .current
    ) -> String {
        guard let date = parseWireTimestamp(at) else { return AppStrings.translate(locale, "thread.scheduledWaiting") }
        let clock = TaskClock(now: now, in: zone)
        let when = formatWhen(
            TaskWhen(day: clock.day(of: date), at: date, booked: false), clock: clock, underHeading: false,
            locale: locale, phone: zone
        )
        return AppStrings.translate(locale, key, ["when": when])
    }
}

/// The question, over the foot of the screen. Swiping it down puts it away.
struct TextQuestionCard: View {
    let question: TextQuestion
    let bottom: CGFloat

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.accessibilityReduceMotion) private var reducesMotion
    @FocusState private var isTyping: Bool
    @GestureState private var pulled: CGFloat = 0
    @State private var wordsHeight: CGFloat = 1
    @State private var roomForWords: CGFloat = 1
    /// How far down the words end, from the top of what is in view.
    @State private var wordsEnd: CGFloat = 1
    @ScaledMetric(relativeTo: .body) private var fade: CGFloat = 28

    private static let wordsSpace = "ask-to-text"

    private var asking: AskToText { .shared }
    private let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)

    var body: some View {
        GeometryReader { screen in
            card(tallest: isTyping ? .infinity : screen.size.height * (textSize.isAccessibilitySize ? 0.7 : 0.45))
                // Close to the keyboard, so there is room to see what is typed.
                .padding(.bottom, isTyping ? 8 : bottom)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        }
    }

    private func card(tallest: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            ScrollViewReader { list in
                ScrollView {
                    words
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { wordsHeight = $0 }
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named(Self.wordsSpace)).maxY
                        } action: { wordsEnd = $0 }
                }
                .coordinateSpace(.named(Self.wordsSpace))
                .onChange(of: question.opened) { _, id in
                    if let id { list.scrollTo(id) }
                }
            }
            .frame(maxHeight: min(wordsHeight, tallest))
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { roomForWords = $0 }
            // With everything in view, a swipe on the words puts the question away too.
            .scrollDisabled(wordsHeight <= roomForWords + 1)
            .overlay(alignment: .bottom) {
                // There is more below.
                if wordsEnd > roomForWords + 1 {
                    LinearGradient(
                        colors: [BrandColor.paper.opacity(0), BrandColor.paper], startPoint: .top, endPoint: .bottom
                    )
                    .frame(height: min(fade, roomForWords / 2))
                    .allowsHitTesting(false)
                }
            }
            if !textSize.isAccessibilitySize { answer }
        }
        .padding(14)
        .frame(maxWidth: 480)
        .background {
            shape.fill(BrandColor.paper).shadow(color: BrandColor.inkFixed.opacity(0.18), radius: 12, x: 0, y: 4)
        }
        .edge(shape, BrandColor.insetDeep)
        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { asking.top = $0 }
        .contentShape(shape)
        .offset(y: pulled)
        .animation(reducesMotion ? nil : .snappy, value: pulled)
        .gesture(swipe)
        .padding(.horizontal, 14)
        // Read before the screen behind it.
        .accessibilityElement(children: .contain)
        .accessibilityLabel(question.title(appLocale))
        .accessibilitySortPriority(1)
        .accessibilityIdentifier("ask-to-text")
        .accessibilityAction(.escape) { asking.close() }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 10)
            .updating($pulled) { drag, distance, _ in distance = max(0, drag.translation.height) }
            .onEnded { drag in
                guard drag.translation.height > 60 || drag.predictedEndTranslation.height > 160 else { return }
                // The first one only takes the keyboard away, not what was typed.
                if isTyping { isTyping = false } else { asking.close() }
            }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var words: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let done = question.done { change(done) }
            Text(question.title(appLocale))
                .font(.golos(15, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
            if let one = question.one {
                field(one)
            } else {
                VStack(spacing: 0) {
                    ForEach(question.offers) { row($0) }
                }
            }
            // With large text there is no room for it outside, and "Send" would show
            // without the question it answers.
            if textSize.isAccessibilitySize { answer }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .disabled(asking.isBusy)
    }

    @ViewBuilder
    private var answer: some View {
        hour
        InlineError(question.failure)
        buttons
    }

    /// Said once when it is the same for all of them.
    @ViewBuilder
    private var hour: some View {
        if let at = question.sendsAt { quiet(TextOffer.goesOut(at, locale: appLocale)) }
        if let missed = TextQuestion.whoOptedOut(question.optedOut, appLocale) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: "bubble.left.and.exclamationmark.bubble.right")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
                quiet(missed)
            }
        }
    }

    /// What happened, with a way back.
    private func change(_ done: ThreadNotice) -> some View {
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            quiet(done.text).frame(maxWidth: .infinity, alignment: .leading)
            Button(Toast.undoLabel(appLocale)) { asking.undo() }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .fixedSize()
        }
    }

    private func quiet(_ words: String) -> some View {
        Text(words)
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted600)
            .multilineTextAlignment(.leading)
    }

    private func field(_ offer: TextOffer) -> some View {
        let box = RoundedRectangle(cornerRadius: 12, style: .continuous)
        return TextField(
            text("thread.scheduledEditText"),
            text: Binding(get: { question.words(of: offer) }, set: { asking.write($0, for: offer.id) }),
            axis: .vertical
        )
        .font(.golos(15))
        .foregroundStyle(BrandColor.ink)
        .lineLimit(1 ... 8)
        .focused($isTyping)
        .padding(12)
        .background(BrandColor.canvas, in: box)
        .edge(box, BrandColor.insetDeep)
        .accessibilityIdentifier("ask-to-text-words")
    }

    /// One customer of several: whether they get the text, and what it says. The arrow opens the whole text.
    private func row(_ offer: TextOffer) -> some View {
        let isOpen = question.opened == offer.id
        return VStack(spacing: 4) {
            HStack(spacing: 4) {
                tick(offer, isOpen: isOpen)
                Button { asking.open(offer.id) } label: {
                    Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.muted600)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(
                    AppStrings.translate(appLocale, "contactsTasks.askTextShow", ["name": offer.name(appLocale)])
                )
                .accessibilityIdentifier("ask-to-text-show")
            }
            if isOpen { field(offer).padding(.bottom, 8) }
        }
        .id(offer.id)
    }

    private func tick(_ offer: TextOffer, isOpen: Bool) -> some View {
        let isChosen = !question.skipped.contains(offer.id)
        let time = offer.newTime(locale: appLocale)
        return Button { asking.toggle(offer.id) } label: {
            HStack(spacing: 10) {
                Image(systemName: isChosen ? "checkmark.square.fill" : "square")
                    .font(.scaled(IconSize.large))
                    .foregroundStyle(isChosen ? BrandColor.olive : BrandColor.muted500)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(offer.name(appLocale))
                        .font(.golos(14, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    // Open, the text itself is in the field.
                    if let time { quiet(time) } else if !isOpen { quiet(question.words(of: offer)) }
                    if question.sendsAt == nil, let at = offer.sends_at {
                        quiet(TextOffer.goesOut(at, locale: appLocale))
                    }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 4)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChosen ? [.isSelected] : [])
    }

    private var buttons: some View {
        WrappingRows(spacing: 8) {
            Button(text("thread.send")) { Task { await asking.send() } }
                .buttonStyle(.filled)
                .disabled(!question.canSend)
                .accessibilityIdentifier("ask-to-text-send")
            Button(text("thread.scheduledDontSend")) { Task { await asking.dontSend() } }
                .buttonStyle(.secondary)
                .accessibilityIdentifier("ask-to-text-dont-send")
        }
        .disabled(asking.isBusy)
    }
}
