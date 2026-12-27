import Foundation

/// What the customer was told about today's visit.
struct ToldCustomer {
    let words: String
    /// It never reached them.
    var hasFailed = false
}

extension ToldCustomer {
    /// "Sam arrives about 9:20 AM". Nil once they are there, or when nobody said anything.
    init?(_ said: TaskOnMyWay, clock: TaskClock, locale: String?, meUserId: String, nameOf: (String) -> String?) {
        if let coming = said.coming, let thereAt = parseWireTimestamp(coming.there_at),
           OnMyWay.isDriving(thereAt, now: clock.now) {
            let isMe = coming.by == meUserId
            let name = nameOf(coming.by) ?? AppStrings.translate(locale, "contactsTasks.teammate")
            let time = taskTime(thereAt, clock: clock, locale: locale)
            self.init(words: AppStrings.translate(
                locale, isMe ? "thread.leadYouOnTheWay" : "thread.leadOnTheWay", ["name": name, "time": time]
            ))
        } else if said.failed {
            self.init(words: AppStrings.translate(locale, "inbox.forYouTextFailed"), hasFailed: true)
        } else {
            return nil
        }
    }
}

/// The button that tells the customer somebody is driving there, on the day of the visit (D296),
/// or that it will be later (D309).
@MainActor
func onMyWayStep(
    _ choices: [OnMyWayChoice], locale: String?, onLate: (@MainActor () -> Void)? = nil,
    onChoose: @escaping @MainActor (OnMyWayChoice) -> Void
) -> NextStep {
    NextStep(
        label: AppStrings.translate(locale, OnMyWay.Copy.action),
        actions: choices.map { choice in
            LineAction(id: String(choice.minutes), label: OnMyWay.presetLabel(choice.minutes)) { onChoose(choice) }
        },
        // It says that pressing one sends a text, so that is no surprise.
        heading: AppStrings.translate(locale, OnMyWay.Copy.prompt),
        instead: onLate.map {
            LineAction(id: "late", label: AppStrings.translate(locale, "contactsTasks.planLate"), onSelect: $0)
        }
    )
}
