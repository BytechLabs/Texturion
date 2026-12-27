import Foundation

/// D226: a tick this phone has made and the server has not heard about. With `checklist`, a
/// change to that instead.
struct SavedTick: Equatable, Sendable {
    let taskId: String?
    let messageId: String?
    let done: Bool
    let at: String
    var checklist: ChecklistChange? = nil
    /// Who ticked it.
    var by: String? = nil
}

/// `data` with `ticks` in it. Everything the app reads goes through here, so a task stays
/// ticked on every screen, and after a restart, until the server has it.
func showingSavedTicks(_ data: Data, query: [String: String?], ticks: [SavedTick]) -> Data {
    guard !ticks.isEmpty else { return data }
    let words = String(decoding: data, as: UTF8.self)
    let here = ticks.filter { tick in
        [tick.taskId, tick.messageId].compactMap { $0 }.contains { words.contains($0) }
    }
    guard !here.isEmpty,
          let json = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed),
          let shown = try? JSONSerialization.data(
              withJSONObject: TickedJson(
                  ticks: here.filter { $0.checklist == nil },
                  lists: here.filter { $0.checklist != nil },
                  status: query["status"] ?? nil
              ).value(json),
              options: .fragmentsAllowed
          )
    else { return data }
    return shown
}

private struct TickedJson {
    let ticks: [SavedTick]
    let lists: [SavedTick]
    let status: String?

    func value(_ json: Any) -> Any {
        if let rows = json as? [Any] { return rows.filter { !leaves($0) }.map(value) }
        if let row = json as? [String: Any] { return record(row) }
        return json
    }

    private func tick(for row: [String: Any]) -> SavedTick? {
        guard let id = row["id"] as? String else { return nil }
        let isTask = row["done"] != nil
        let isMessage = row["done_at"] != nil
        if let own = ticks.first(where: { ($0.taskId == id && isTask) || ($0.messageId == id && isMessage) }) {
            return own
        }
        guard isTask, let messageId = row["message_id"] as? String else { return nil }
        return ticks.first { $0.messageId == messageId }
    }

    /// A list of what is open does not hold a ticked task, and the other way round.
    private func leaves(_ json: Any) -> Bool {
        guard let row = json as? [String: Any], row["done"] != nil, let tick = tick(for: row) else { return false }
        return (status == "open" && tick.done) || (status == "done" && !tick.done)
    }

    private func record(_ row: [String: Any]) -> [String: Any] {
        var fields = row.mapValues(value)
        if let tick = tick(for: row) {
            if row["done"] != nil {
                fields["done"] = tick.done
                if row["status"] != nil { fields["status"] = tick.done ? "done" : "open" }
            }
            func say(_ key: String, _ value: String?) {
                guard row[key] != nil else { return }
                fields[key] = tick.done ? (value ?? NSNull() as Any) : NSNull()
            }
            say("done_at", tick.at)
            say("done_by_user_id", tick.by)
        }
        changeChecklist(&fields)
        leaveOutOfMyDay(&fields)
        return fields
    }

    private func changeChecklist(_ fields: inout [String: Any]) {
        let id = fields["id"] as? String
        let changes = lists.filter { $0.taskId != nil && $0.taskId == id }.compactMap(\.checklist)
        guard !changes.isEmpty, let list = fields["checklist"],
              let data = try? JSONSerialization.data(withJSONObject: list, options: .fragmentsAllowed),
              let lines = try? JSONDecoder().decode([ChecklistLine].self, from: data)
        else { return }
        let shown = changes.reduce(lines) { now, change in change.applied(to: now) }
        fields["checklist"] = shown.map { ["id": $0.id, "text": $0.text, "done": $0.done] as [String: Any] }
    }

    /// What is left for me to do today, without what I have just done.
    private func leaveOutOfMyDay(_ fields: inout [String: Any]) {
        guard let mine = fields["my_tasks"] as? [[String: Any]] else { return }
        let left = mine.filter { task in !ticks.contains { $0.done && $0.isFor(task) } }
        let gone = mine.count - left.count
        guard gone > 0 else { return }
        fields["my_tasks"] = left
        guard var totals = fields["totals"] as? [String: Any] else { return }
        if let count = totals["my_tasks"] as? Int { totals["my_tasks"] = max(0, count - gone) }
        fields["totals"] = totals
    }
}

private extension SavedTick {
    func isFor(_ task: [String: Any]) -> Bool {
        (taskId != nil && task["task_id"] as? String == taskId)
            || (messageId != nil && task["message_id"] as? String == messageId)
    }
}
