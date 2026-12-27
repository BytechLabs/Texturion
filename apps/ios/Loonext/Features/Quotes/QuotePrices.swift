import SwiftUI

// A quote's one price, or the two or three the customer picks from (D282).
// Mirrors `apps/web/src/components/thread/quote-prices.tsx`.

private let quoteOptionsMax = 3
private let quoteOptionNameMax = 60

/// "$450", or "$450 to $2,100" while they can still pick. An amount stays in one piece
/// where the line has to wrap.
func quotePrice(_ low: Int, to high: Int? = nil, _ currency: BillingCurrency, locale: String?) -> String {
    func money(_ cents: Int) -> String {
        formatMoneyIn(cents, currency, audience: currency, locale: locale)
            .replacingOccurrences(of: " ", with: "\u{00A0}")
    }
    guard let high, high > low else { return money(low) }
    return AppStrings.translate(locale, "quotes.priceRange", ["low": money(low), "high": money(high)])
}

/// One price as it is typed. The name is only asked for once there are several.
struct TypedPrice: Identifiable, Equatable {
    let id = UUID()
    var name = ""
    var amount = ""
}

func typedPrices(of quote: Quote) -> [TypedPrice] {
    guard let options = quote.options else { return [TypedPrice(amount: typedAmount(quote.amount_cents))] }
    return options.map { TypedPrice(name: $0.name, amount: typedAmount($0.amount_cents)) }
}

struct ReadPrices {
    /// The lowest. Nil until every price has an amount.
    let amountCents: Int?
    /// Nil for one price.
    let options: [QuoteOption]?
    /// The words for what is still missing.
    let missing: String?

    func label(_ currency: BillingCurrency, locale: String?) -> String? {
        amountCents.map { quotePrice($0, to: options?.map(\.amount_cents).max(), currency, locale: locale) }
    }
}

func readPrices(_ prices: [TypedPrice], locale: String) -> ReadPrices {
    let read = prices.map { price in
        QuoteOption(
            name: price.name.trimmingCharacters(in: .whitespacesAndNewlines),
            amount_cents: parsePaymentAmountToCents(price.amount, locale: locale) ?? 0
        )
    }
    let isPriced = read.allSatisfy { $0.amount_cents > 0 }
    let options = read.count > 1 ? read : nil
    var missing: String?
    if !isPriced {
        missing = "quotes.needAmount"
    } else if options?.contains(where: \.name.isEmpty) == true {
        missing = "quotes.needPriceNames"
    }
    return ReadPrices(
        amountCents: isPriced ? read.map(\.amount_cents).min() : nil, options: options, missing: missing
    )
}

/// The amount, or a row for each price once there are several.
struct QuotePrices: View {
    @Binding var prices: [TypedPrice]
    /// The way out of the form, beside the first line.
    var onClose: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize
    @ScaledMetric(relativeTo: .body) private var amountWidth: CGFloat = 88
    @FocusState private var named: TypedPrice.ID?

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if prices.count > 1 { several } else { one }
            if prices.count < quoteOptionsMax {
                Button { prices.append(TypedPrice()) } label: { Label(t("quotes.addPrice"), systemImage: "plus") }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .padding(.vertical, 4)
            }
        }
        .onChange(of: prices.map(\.id)) { before, now in
            // The first price is the one with an amount and no name yet. Its field is there by the next turn.
            guard before.count == 1, now.count == 2, before.first == now.first else { return }
            Task { named = now.first }
        }
    }

    @ViewBuilder
    private var one: some View {
        if let price = prices.first {
            HStack(spacing: 6) {
                TextField(t("quotes.amountLabel"), text: binding(price).amount)
                    .keyboardType(.decimalPad)
                if let onClose { CloseFormButton(onPress: onClose) }
            }
        }
    }

    @ViewBuilder
    private var several: some View {
        headings
        ForEach(Array(prices.enumerated()), id: \.element.id) { index, price in
            QuotePriceRow(price: binding(price), number: index + 1, amountWidth: amountWidth, named: $named) {
                prices.removeAll { $0.id == price.id }
            }
        }
        .textFieldStyle(.roundedBorder)
    }

    /// With large text the names are in the fields, which stand under each other then.
    @ViewBuilder
    private var headings: some View {
        if !textSize.isAccessibilitySize || onClose != nil {
            HStack(alignment: .bottom, spacing: 0) {
                if textSize.isAccessibilitySize {
                    Spacer(minLength: 0)
                } else {
                    FieldLabel(t("quotes.priceName")).frame(maxWidth: .infinity, alignment: .leading)
                    FieldLabel(t("quotes.amountLabel")).frame(width: amountWidth, alignment: .leading)
                }
                if let onClose {
                    CloseFormButton(onPress: onClose)
                } else {
                    Color.clear.frame(width: 44, height: 1)
                }
            }
        }
    }

    /// By its id, because a field that is taken away still writes once.
    private func binding(_ price: TypedPrice) -> Binding<TypedPrice> {
        Binding(
            get: { prices.first { $0.id == price.id } ?? price },
            set: { changed in
                guard let index = prices.firstIndex(where: { $0.id == price.id }) else { return }
                prices[index] = changed
            }
        )
    }
}

private struct QuotePriceRow: View {
    @Binding var price: TypedPrice
    let number: Int
    let amountWidth: CGFloat
    let named: FocusState<TypedPrice.ID?>.Binding
    let onRemove: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key, ["number": String(number)])
    }

    var body: some View {
        if textSize.isAccessibilitySize {
            VStack(spacing: 4) {
                name
                HStack(spacing: 0) {
                    amount
                    remove
                }
            }
        } else {
            HStack(spacing: 0) {
                name.padding(.trailing, 6)
                amount.frame(width: amountWidth)
                remove
            }
        }
    }

    private var name: some View {
        TextField(textSize.isAccessibilitySize ? t("quotes.priceName") : "", text: $price.name, axis: .vertical)
            .focused(named, equals: price.id)
            .accessibilityLabel(t("quotes.priceNameOf"))
            .onChange(of: price.name) { _, typed in
                // It takes a second line where it needs one, but a name has no line breaks.
                let kept = String(typed.filter { !$0.isNewline }.prefix(quoteOptionNameMax))
                if kept != typed { price.name = kept }
            }
    }

    private var amount: some View {
        TextField(textSize.isAccessibilitySize ? t("quotes.amountLabel") : "", text: $price.amount)
            .keyboardType(.decimalPad)
            .accessibilityLabel(t("quotes.priceAmountOf"))
    }

    private var remove: some View {
        Button { onRemove() } label: {
            Image(systemName: "minus.circle")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted500)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(t("quotes.removePrice"))
    }
}
