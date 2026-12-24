import SwiftUI

/// Lays views out like words in a paragraph: side by side, then on to the next line. The
/// views on one line are centred on it.
struct WrappingRows: Layout {
    let spacing: CGFloat
    /// The gap between two lines, when it isn't the gap between two views.
    var lineSpacing: CGFloat?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let placed = frames(of: subviews, width: proposal.width ?? .infinity)
        return CGSize(width: placed.map(\.maxX).max() ?? 0, height: placed.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (subview, frame) in zip(subviews, frames(of: subviews, width: bounds.width)) {
            subview.place(
                at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                proposal: ProposedViewSize(frame.size)
            )
        }
    }

    private func frames(of subviews: Subviews, width: CGFloat) -> [CGRect] {
        var placed: [CGRect] = []
        var lineStart = 0
        var next = CGPoint.zero
        var lineHeight: CGFloat = 0
        func endLine() {
            for index in lineStart ..< placed.count {
                placed[index].origin.y = next.y + (lineHeight - placed[index].height) / 2
            }
            lineStart = placed.count
            next = CGPoint(x: 0, y: next.y + lineHeight + (lineSpacing ?? spacing))
            lineHeight = 0
        }
        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if next.x > 0, next.x + size.width > width { endLine() }
            placed.append(CGRect(origin: next, size: size))
            next.x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
        }
        endLine()
        return placed
    }
}
