import SwiftUI

private let typingPause: Duration = .milliseconds(300)
private let minSearchDigits = 2
private let maxSearchDigits = 7
private let numbersAtFirst = 5

/// A number to order. `e164` is nil in Canada, where carriers show the digits only once it's yours.
struct NumberPick: Equatable, Sendable {
    let country: String
    let areaCode: String
    var e164: String?
}

/// What one search found.
private struct NumberOffer {
    let area: AreaCode
    let result: AvailableNumbersResult
    let isNearby: Bool

    var firstPick: NumberPick? {
        if result.masked { return NumberPick(country: area.country, areaCode: area.code) }
        return result.data.first.map { pick($0.phone_number) }
    }

    func pick(_ e164: String) -> NumberPick {
        NumberPick(country: area.country, areaCode: areaCodeOf(e164), e164: e164)
    }

    /// The list, with a number picked earlier on top when this search didn't return it.
    func numbers(with picked: NumberPick?) -> [AvailableNumber] {
        guard let e164 = picked?.e164, !result.data.contains(where: { $0.phone_number == e164 }) else {
            return result.data
        }
        return [AvailableNumber(phone_number: e164, region: nil, features: [])] + result.data
    }
}

func areaCodeOf(_ e164: String) -> String {
    String(e164.dropFirst(2).prefix(3))
}

/// Finds a number by city or area code. The first one is picked, so agreeing takes no press.
/// `selection` goes back to nil once the search no longer covers the last pick.
@MainActor
struct NumberPicker: View {
    let repo: SettingsRepository
    /// The workspace's own country once it has a number. Nil searches both.
    let country: String?
    let startAt: String
    @Binding var selection: NumberPick?
    /// Setting up only: bring the number they already have.
    let onUseOwn: (@MainActor () -> Void)?

    @State private var search: String
    @State private var digits = ""
    @State private var places: LoadState<[AreaCode]> = .loading
    @State private var offer: LoadState<NumberOffer> = .loading
    @State private var searchesDigits = false
    @State private var tries = 0
    @FocusState private var isSearchingDigits: Bool

    @Environment(\.appLocale) private var appLocale

    init(
        repo: SettingsRepository,
        country: String?,
        startAt: String,
        selection: Binding<NumberPick?>,
        onUseOwn: (@MainActor () -> Void)? = nil
    ) {
        self.repo = repo
        self.country = country
        self.startAt = startAt
        _selection = selection
        self.onUseOwn = onUseOwn
        _search = State(initialValue: startAt)
    }

    private var typed: String { search.trimmingCharacters(in: .whitespaces) }

    private var area: AreaCode? {
        guard case .ready(let found) = places else { return nil }
        return found.first { $0.code == typed }
    }

    private var offeredArea: AreaCode? {
        guard case .ready(let offer) = offer else { return nil }
        return offer.area
    }

    /// One digit narrows nothing, and the server refuses it.
    private var wantedDigits: String? {
        digits.count >= minSearchDigits ? digits : nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(text("numberPicker.areaCode"), text: $search, prompt: example)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .fieldBox(text("numberPicker.areaCode"))
                .onChange(of: search) { selection = nil }
            if let area { note(area.region) }
            results
        }
        .task(id: "\(typed)|\(tries)") { await findPlaces() }
        .task(id: "\(area?.code ?? "")|\(wantedDigits ?? "")|\(tries)") { await findNumbers() }
    }

    private var example: Text {
        let isCanadian = (country ?? Locale.current.region?.identifier) == "CA"
        return Text(text(isCanadian ? "numberPicker.exampleCa" : "numberPicker.exampleUs"))
            .foregroundStyle(BrandColor.muted600)
    }

    @ViewBuilder
    private var results: some View {
        switch places {
        case .loading:
            finding
        case .failed(let message):
            LoadError(message: message, variant: .inline) { tries += 1 }
            ownNumber
        case .ready(let found):
            if area != nil {
                numbers
            } else {
                if found.isEmpty, !typed.isEmpty { note(text("numberPicker.noMatch")) }
                ForEach(found, id: \.code) { place in
                    smallButton("(\(place.code)) \(place.region)") { search = place.code }
                }
                ownNumber
            }
        }
    }

    @ViewBuilder
    private var numbers: some View {
        switch offer {
        case .loading:
            finding
        case .failed(let message):
            LoadError(message: message, variant: .inline) { tries += 1 }
            ownNumber
        case .ready(let offer) where offer.result.masked:
            let vars = ["code": offer.area.code]
            Text(text(offer.isNearby ? "numberPicker.assignedNearby" : "numberPicker.assigned", vars))
                .font(.golos(16))
                .padding(.top, 12)
            if !offer.isNearby { note(text("numberPicker.assignedNote", vars)) }
            ownNumber
        case .ready(let offer):
            choices(offer)
        }
    }

    @ViewBuilder
    private func choices(_ offer: NumberOffer) -> some View {
        let numbers = offer.numbers(with: selection)
        if searchesDigits { digitsField }
        if numbers.isEmpty {
            note(
                digits.isEmpty
                    ? text("numberPicker.none")
                    : text("numberPicker.noneWithDigits", ["digits": digits])
            )
        } else if offer.isNearby {
            note(text("numberPicker.nearby", ["code": offer.area.code]))
        }
        ChoiceCards(
            options: numbers.prefix(searchesDigits ? numbers.count : numbersAtFirst).map { number in
                ChoiceOption(
                    number.phone_number,
                    title: formatPhone(number.phone_number),
                    trailing: offer.isNearby ? number.region : nil,
                    phoneNumber: number.phone_number
                )
            },
            selected: selection?.e164
        ) { selection = offer.pick($0) }
            .padding(.top, 6)
        WrappingRows(spacing: 8) {
            ownNumber
            if !searchesDigits, !numbers.isEmpty {
                smallButton(text("numberPicker.byDigits")) { searchesDigits = true }
            }
        }
    }

    @ViewBuilder
    private var ownNumber: some View {
        if let onUseOwn { smallButton(text("numberPicker.useOwn"), action: onUseOwn) }
    }

    private var digitsField: some View {
        TextField(text("numberPicker.byDigits"), text: digitsText, prompt: Text(verbatim: ""))
            .keyboardType(.numberPad)
            .focused($isSearchingDigits)
            .fieldBox(text("numberPicker.byDigits"))
            .onAppear { isSearchingDigits = true }
            .padding(.vertical, 8)
    }

    private var digitsText: Binding<String> {
        Binding(
            get: { digits },
            set: { typed in
                let before = wantedDigits
                digits = String(typed.filter(\.isNumber).prefix(maxSearchDigits))
                if wantedDigits != before { selection = nil }
            }
        )
    }

    private var finding: some View {
        ProgressView()
            .frame(maxWidth: .infinity, minHeight: 240)
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 6)
    }

    private func smallButton(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(minHeight: 44)
    }

    private func findPlaces() async {
        let query = typed
        guard !query.isEmpty else {
            places = .ready([])
            return
        }
        if query != startAt { try? await Task.sleep(for: typingPause) }
        if Task.isCancelled { return }
        do {
            let found = try await repo.areaCodes(search: query, country: country, locale: appLocale)
            if !Task.isCancelled { places = .ready(found) }
        } catch {
            if !Task.isCancelled { places = .failed(error.userMessage) }
        }
    }

    private func findNumbers() async {
        guard let area else { return }
        let wanted = wantedDigits
        if wanted != nil { try? await Task.sleep(for: typingPause) }
        if Task.isCancelled { return }
        if offeredArea != area { offer = .loading }
        do {
            let found = try await loadOffer(area, digits: wanted)
            if Task.isCancelled { return }
            offer = .ready(found)
            // An area code on its own is a pick only where the carrier hides the digits.
            if selection == nil || (selection?.e164 == nil && !found.result.masked) { selection = found.firstPick }
        } catch {
            if !Task.isCancelled { offer = .failed(error.userMessage) }
        }
    }

    private func loadOffer(_ area: AreaCode, digits: String?) async throws -> NumberOffer {
        let exact = try await repo.availableNumbers(country: area.country, areaCode: area.code, contains: digits)
        guard !exact.masked, exact.data.isEmpty else {
            return NumberOffer(area: area, result: exact, isNearby: false)
        }
        let nearby = try await repo.availableNumbers(
            country: area.country, areaCode: area.code, bestEffort: true, contains: digits
        )
        return NumberOffer(area: area, result: nearby, isNearby: true)
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

/// `NumberPicker` for a workspace that already pays. `onPick` places the order.
@MainActor
struct NumberPickerSheet: View {
    let scope: SettingsScope
    let country: String
    let initialAreaCode: String?
    let title: String
    var note: String?
    let pending: Bool
    let error: String?
    let onDismiss: @MainActor () -> Void
    let onPick: @MainActor (NumberPick) -> Void

    @State private var pick: NumberPick?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let note {
                        ReadOnlyLine(note).padding(.bottom, 12)
                    }
                    NumberPicker(
                        repo: scope.repo,
                        country: country,
                        startAt: initialAreaCode ?? "",
                        selection: $pick
                    )
                    .disabled(pending)
                    InlineError(error)
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom) {
                PrimaryButton(
                    title: AppStrings.translate(appLocale, pending ? "numberPicker.ordering" : "numberPicker.order"),
                    enabled: pick != nil && !pending
                ) {
                    if let pick { onPick(pick) }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 8)
                .background(BrandColor.canvas)
            }
            .background(BrandColor.canvas)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { onDismiss() }
                        .disabled(pending)
                }
            }
        }
        .tint(BrandColor.olive)
        .presentationDetents([.large])
        .interactiveDismissDisabled(pending)
    }
}
