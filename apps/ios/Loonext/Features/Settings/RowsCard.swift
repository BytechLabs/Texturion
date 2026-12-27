import SwiftUI

/// One card of rows with a line between them. A nil row is left out, and with none there is no card.
@MainActor
struct RowsCard: View {
    let rows: [AnyView?]

    init(_ rows: AnyView?...) {
        self.rows = rows
    }

    var body: some View {
        // Named by its place in the full list, so a row that appears later leaves the others open.
        let shown = rows.enumerated().compactMap { index, row in row.map { (index: index, view: $0) } }
        if !shown.isEmpty {
            PaperCard {
                VStack(spacing: 0) {
                    ForEach(shown, id: \.index) { row in
                        if row.index != shown.first?.index { RowDivider() }
                        row.view
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 4)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
    }
}
