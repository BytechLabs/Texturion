import Foundation

/// What needs the member, in the order to deal with it.
enum NeedKind: String, CaseIterable, Sendable {
    case textAlert = "text_alert"
    case task
    case reminder
    case waiting
}

protocol Need {
    var kind: NeedKind { get }
    /// The conversation, or the task for a task.
    var id: String { get }
    /// When the customer last said something. Only read for `waiting`.
    var at: String? { get }
    /// A teammate's task on the conversation is late. Only read for `waiting`.
    var late: Bool { get }
}

/// D247: the list at the top of For you. The hand-port of
/// `packages/shared/src/needs-you.ts`, held to the same examples
/// (`vectors/needs-you.json`) as the website and Android.
enum NeedsYou {
    /// What fits on a phone with the rest of the page still in view.
    static let shown = 5

    /// Every need in order, each thing once: a conversation there for two reasons keeps the first.
    static func inOrder<Row: Need>(_ needs: [Row]) -> [Row] {
        var listed = Set<String>()
        var rows: [Row] = []
        for kind in NeedKind.allCases {
            let ofKind = needs.filter { $0.kind == kind }
            for need in kind == .waiting ? newestFirst(ofKind) : ofKind {
                let thing = kind == .task ? "task" : "conversation"
                if listed.insert("\(thing) \(need.id)").inserted { rows.append(need) }
            }
        }
        return rows
    }

    /// The few to show first. Every kind there is keeps a place among them.
    static func first<Row: Need>(_ inOrder: [Row], limit: Int = shown) -> [Row] {
        guard inOrder.count > limit else { return inOrder }
        var kept = Set(NeedKind.allCases.compactMap { kind in inOrder.firstIndex(where: { $0.kind == kind }) })
        for index in inOrder.indices where kept.count < limit { kept.insert(index) }
        return kept.sorted().map { inOrder[$0] }
    }

    /// So an old "thanks!" nobody answered never hides a new lead. Late ones lead.
    private static func newestFirst<Row: Need>(_ needs: [Row]) -> [Row] {
        needs.enumerated()
            .sorted { left, right in
                if left.element.late != right.element.late { return left.element.late }
                let (said, saidNext) = (time(left.element), time(right.element))
                // `sorted` may reorder equals, so the order they came in breaks a tie.
                return said == saidNext ? left.offset < right.offset : said > saidNext
            }
            .map(\.element)
    }

    private static func time(_ need: some Need) -> Date { parseWireTimestamp(need.at) ?? .distantPast }
}
