import Foundation

/// Thin, typed /v1 readers mirroring the Android repositories. Feature
/// modules own their mutation calls; these are the shared list/bootstrap
/// reads the shell and the four tabs need.
struct MeApi: Sendable {
    let api: ApiClient

    /// Company-exempt without `companyId`; hydrated company view with it.
    func me(companyId: String? = nil) async throws -> Me {
        try await api.get("/v1/me", companyId: companyId)
    }

    /// #476: what this member has done in this workspace. NOT company-exempt,
    /// unlike `me()` — the answer is scoped to the workspace they are in, so
    /// the id is required rather than optional.
    func firsts(companyId: String) async throws -> MemberFirsts {
        try await api.get("/v1/me/firsts", companyId: companyId)
    }

    /// #521: what this member was told about why they were added. Scoped to the
    /// workspace for the same reason `firsts` above is: the answer belongs to
    /// one membership, and somebody in two workspaces was added to each of them
    /// for a different reason.
    ///
    /// Its own route rather than a field on `/v1/me`, which is the hottest read
    /// in the product: this one matters on a single screen, once.
    func joiningNote(companyId: String) async throws -> JoiningNote {
        try await api.get("/v1/me/joining-note", companyId: companyId)
    }

    /// #286: finished, or skipped — the same call either way, because a skip
    /// that comes back tomorrow is not a skip. Idempotent server-side, so a
    /// retry after a dropped response is a 200 rather than an error.
    func markOriented(companyId: String) async throws {
        let _: JSONValue = try await api.post(
            "/v1/me/oriented",
            body: JSONValue.object([:]),
            companyId: companyId
        )
    }

    func updateDisplayName(_ name: String) async throws {
        let _: JSONValue = try await api.patch(
            "/v1/me",
            body: JSONValue.object(["display_name": .string(name)])
        )
    }

    /// The signed-in person's own open invites, from every company.
    func myInvites() async throws -> [Invite] {
        let invites: Page<Invite> = try await api.get("/v1/invites/mine")
        return invites.data
    }

    func acceptInvite(_ inviteId: String) async throws -> AcceptedInvite {
        try await api.post(
            "/v1/invites/accept",
            body: JSONValue.object(["invite_id": .string(inviteId)])
        )
    }

    /// Owner only, until the workspace is erased.
    func reopenWorkspace(_ companyId: String) async throws -> ReopenedWorkspace {
        try await api.post("/v1/company/reopen", companyId: companyId)
    }

    /// #228: the language THIS member reads the app in.
    ///
    /// `nil` is sent as a JSON null rather than omitted, and the difference is
    /// the whole feature: the route treats an absent key as "leave it alone"
    /// and an explicit null as "ask the device, then the workspace". Omitting it
    /// would make "Same as this phone" a control that does nothing.
    func updateLocale(_ locale: String?) async throws {
        let _: JSONValue = try await api.patch(
            "/v1/me",
            body: JSONValue.object(["locale": locale.map(JSONValue.string) ?? JSONValue.null])
        )
    }

    /// #540: which dashboard panels this member has put away.
    ///
    /// PUT because the body IS the whole set. A member switching two panels off is
    /// describing the screen they want, not applying a delta to a state they cannot
    /// see — two devices toggling from stale state would otherwise merge into a
    /// layout neither of them asked for.
    ///
    /// There is no matching read: the set arrives on `me()`, embedded in the
    /// membership, so the landing screen knows the layout before it draws.
    func setDashboardHidden(companyId: String, hidden: [String]) async throws {
        let _: JSONValue = try await api.put(
            "/v1/me/dashboard",
            body: JSONValue.object(["hidden": .array(hidden.map(JSONValue.string))]),
            companyId: companyId
        )
    }

    /// #736: this member's own For you layout, or `nil` to put the default back.
    ///
    /// `nil` goes up as an explicit JSON null: the Worker's schema requires the
    /// `layout` key, and an omitted one is a 422 rather than a reset.
    func setDashboardLayout(companyId: String, layout: DashboardLayout?) async throws {
        let value: JSONValue
        if let layout {
            let panels: [JSONValue] = layout.panels.map { entry in
                JSONValue.object([
                    "id": JSONValue.string(entry.id),
                    "size": JSONValue.string(entry.size),
                ])
            }
            value = JSONValue.object(["panels": JSONValue.array(panels)])
        } else {
            value = JSONValue.null
        }
        let _: JSONValue = try await api.put(
            "/v1/me/dashboard-layout",
            body: JSONValue.object(["layout": value]),
            companyId: companyId
        )
    }
}

struct ForYouApi: Sendable {
    let api: ApiClient

    func forYou(companyId: String, lineId: String? = nil) async throws -> ForYou {
        try await api.get("/v1/for-you", query: ["phone_number_id": lineId], companyId: companyId)
    }

    func scheduleDecisions(companyId: String) async throws -> ScheduleDecisionsResponse {
        try await api.get("/v1/calendar/attention", companyId: companyId)
    }

    func resolveScheduleDecision(
        companyId: String, id: String, decision: ScheduleDecisionRequest
    ) async throws -> ScheduleDecisionResult {
        try await api.post("/v1/calendar/attention/\(id)/resolve", body: decision, companyId: companyId)
    }

    /// #239: the response-time report. Its own call rather than a section of
    /// /v1/for-you — it answers a different question (how are we doing) from the
    /// queue (what needs doing), and it is windowed, so folding it in would make
    /// the queue refetch every time somebody switched 7/30/90 days.
    func responseTime(companyId: String, days: Int) async throws -> ResponseTimeReport {
        try await api.get("/v1/reports/response-time", query: ["days": String(days)], companyId: companyId)
    }

    /// #313: how customers rate the work. Windowed like its neighbour above and
    /// read separately for the same reason.
    func satisfaction(companyId: String, days: Int = 30) async throws -> SatisfactionReport {
        try await api.get("/v1/reports/satisfaction", query: ["days": String(days)], companyId: companyId)
    }

    /// #288: has this crew earned the referral ask?
    ///
    /// Its own read, and a cheap one — five facts and a decision the server has
    /// already made. Behind `billing.manage` like the rest of the referrals
    /// router, so the caller checks the capability before asking rather than
    /// collecting a 403 on every trip through the home screen.
    func referralMoment(companyId: String) async throws -> ReferralMoment {
        try await api.get("/v1/referrals/moment", companyId: companyId)
    }

    /// #288: the link itself. Reading it mints a code the first time, so the home
    /// screen reads it only for a crew it is about to ask.
    func referrals(companyId: String) async throws -> ReferralsView {
        try await api.get("/v1/referrals", companyId: companyId)
    }

    /// #288: "Not now."
    ///
    /// 204 No Content, so nothing is decoded — a typed `post` would throw on the
    /// empty body of a SUCCESSFUL call, the same trap `dismissWinback` documents.
    func dismissReferralAsk(companyId: String) async throws {
        _ = try await api.raw("POST", "/v1/referrals/dismiss", companyId: companyId)
    }

    /// #354: quoted, won, still out. Its own read for the same reason the
    /// response time above is — it answers "how are we doing" rather than "what
    /// needs doing", and folding it into the queue would refetch everything.
    func pipeline(companyId: String, days: Int = 30) async throws -> PipelineReportResponse {
        try await api.get("/v1/reports/pipeline?days=\(days)", companyId: companyId)
    }

    /// #301: where these customers came from. Fixed at 30 days like the
    /// pipeline beside it — "where did this month's work come from" is the
    /// question, not a window somebody tunes.
    func leadSources(companyId: String, days: Int = 30) async throws -> LeadSourceReport {
        try await api.get("/v1/reports/lead-sources?days=\(days)", companyId: companyId)
    }

    /// #342: spam marks that do not look like spam. Its own call rather than a
    /// section of /v1/for-you — it answers a different question and is empty
    /// on nearly every day.
    func spamReview(companyId: String) async throws -> SpamReviewPage {
        try await api.get("/v1/spam-review", companyId: companyId)
    }

    /// The two answers. Lifting the mark puts the thread back in the inbox;
    /// confirming it says "yes, still spam" without making the decision
    /// permanent again — new activity can raise it later.
    func answerSpamReview(
        companyId: String,
        conversationId: String,
        notSpam: Bool
    ) async throws {
        let body: JSONValue = notSpam
            ? .object(["is_spam": .bool(false)])
            : .object(["spam_reviewed": .bool(true)])
        let _: Conversation = try await api.patch(
            "/v1/conversations/\(conversationId)",
            body: body,
            companyId: companyId
        )
    }
}

/// Which conversations the inbox is showing. The list and "select all matching"
/// send this same filter, so a bulk action reaches exactly the rows in the list.
struct ConversationFilter: Sendable, Equatable {
    var status: String?
    var assignedUserId: String?
    var unassigned = false
    var phoneNumberId: String?
    var tagId: String?
    var spam = false
    var unread = false
    /// #293: "only" or "all". Nil hides what this member snoozed.
    var snoozed: String?
    /// #508: "only" keeps threads nobody has replied to. Nil shows both kinds.
    var awaiting: String?

    /// Unset fields are left out: the server reads a missing one as its default.
    var fields: [String: JSONValue] {
        let all: [String: JSONValue?] = [
            "status": status.map(JSONValue.string),
            "assigned_user_id": assignedUserId.map(JSONValue.string),
            "unassigned": unassigned ? .bool(true) : nil,
            "phone_number_id": phoneNumberId.map(JSONValue.string),
            "tag_id": tagId.map(JSONValue.string),
            "is_spam": spam ? .bool(true) : nil,
            "unread": unread ? .bool(true) : nil,
            "snoozed": snoozed.map(JSONValue.string),
            "awaiting": awaiting.map(JSONValue.string),
        ]
        return all.compactMapValues { $0 }
    }
}

struct InboxApi: Sendable {
    let api: ApiClient

    func conversations(
        companyId: String,
        filter: ConversationFilter = ConversationFilter(),
        pinned: String? = nil,
        q: String? = nil,
        cursor: String? = nil,
        limit: Int = 25
    ) async throws -> Page<ConversationListItem> {
        try await api.get(
            "/v1/conversations",
            query: [
                "status": filter.status,
                "assigned_user_id": filter.assignedUserId,
                "unassigned": filter.unassigned ? "true" : nil,
                "phone_number_id": filter.phoneNumberId,
                "tag_id": filter.tagId,
                "is_spam": filter.spam ? "true" : nil,
                "unread": filter.unread ? "true" : nil,
                "pinned": pinned,
                "snoozed": filter.snoozed,
                "awaiting": filter.awaiting,
                "q": q,
                "cursor": cursor,
                "limit": String(limit),
            ],
            companyId: companyId,
            useOfflineFallback: false
        )
    }
}

/// #280 — saved views.
///
/// A view holds FILTER PARAMETERS, never conversation ids. Opening one replays
/// them through `InboxApi.conversations`, so #106 number access applies per
/// viewer and a shared view grants nothing.
struct SavedViewsApi: Sendable {
    let api: ApiClient

    func list(companyId: String) async throws -> SavedViewPage {
        try await api.get(
            "/v1/saved-views",
            query: ["surface": "conversations"],
            companyId: companyId
        )
    }

    /// Queue badges, for at most `SavedViewLimits.countMaxViews` views.
    ///
    /// Capped on this side as well as the server's, so the two ends agree about
    /// what was asked. A badge that silently never arrives looks like a bug.
    func counts(companyId: String, ids: [String]) async throws -> SavedViewCounts {
        try await api.get(
            "/v1/saved-views/counts",
            query: [
                "surface": "conversations",
                "ids": ids.prefix(SavedViewLimits.countMaxViews).joined(separator: ","),
            ],
            companyId: companyId
        )
    }

    func create(
        companyId: String,
        name: String,
        filters: [String: JSONValue],
        shared: Bool
    ) async throws -> SavedView {
        try await api.post(
            "/v1/saved-views",
            body: JSONValue.object([
                "surface": .string("conversations"),
                "name": .string(name),
                "filters": .object(filters),
                "shared": .bool(shared),
            ]),
            companyId: companyId
        )
    }

    func rename(companyId: String, id: String, name: String) async throws -> SavedView {
        try await api.patch(
            "/v1/saved-views/\(id)",
            body: JSONValue.object(["name": .string(name)]),
            companyId: companyId
        )
    }

    func share(companyId: String, id: String, shared: Bool) async throws -> SavedView {
        try await api.patch(
            "/v1/saved-views/\(id)",
            body: JSONValue.object(["shared": .bool(shared)]),
            companyId: companyId
        )
    }

    func delete(companyId: String, id: String) async throws {
        try await api.delete("/v1/saved-views/\(id)", companyId: companyId)
    }

    /// Land on this view, or on nothing when `viewId` is nil.
    func setDefault(companyId: String, viewId: String?) async throws {
        let _: JSONValue = try await api.put(
            "/v1/saved-views/default",
            body: JSONValue.object([
                "surface": .string("conversations"),
                "view_id": viewId.map { JSONValue.string($0) } ?? .null,
            ]),
            companyId: companyId
        )
    }
}

struct TasksApi: Sendable {
    let api: ApiClient

    /// NO params silently means status=open + assignee=me; ANY explicit filter
    /// param disables BOTH defaults.
    func list(
        companyId: String,
        filters: TaskListFilters = TaskListFilters(),
        cursor: String? = nil,
        limit: Int = 25
    ) async throws -> Page<TaskItem> {
        try await api.get(
            "/v1/tasks",
            query: taskQueryParams(filters, cursor: cursor, limit: limit),
            companyId: companyId
        )
    }

    /// The first `count` full pages as one. `next_cursor` is set when there are more.
    func pages(companyId: String, filters: TaskListFilters, count: Int) async throws -> Page<TaskItem> {
        var tasks: [TaskItem] = []
        var cursor: String?
        for _ in 0 ..< count {
            let page = try await list(
                companyId: companyId, filters: filters, cursor: cursor, limit: taskPageLimit
            )
            tasks += page.data
            cursor = page.next_cursor
            if cursor == nil { break }
        }
        return Page(data: tasks, next_cursor: cursor)
    }

    /// The tasks `filters` leaves as a spreadsheet, its headings in `locale`.
    func exportCsv(companyId: String, filters: TaskListFilters, locale: String) async throws -> String {
        var query = taskQueryParams(filters)
        query["lang"] = locale
        let data = try await api.raw("GET", "/v1/tasks/export.csv", query: query, companyId: companyId)
        return String(decoding: data, as: UTF8.self)
    }

    /// #478: one change to every task in `ids`.
    ///
    /// There is no send action and there never can be: the server's zod enum
    /// and the SQL enum are the two gates, and this method cannot express one.
    func bulk(companyId: String, change: TaskBulkChange, ids: [String]) async throws -> BulkTasksResult {
        try await api.post("/v1/tasks/bulk", body: change.body(ids: ids), companyId: companyId)
    }

    /// #693: the workspace tags, for the label filter, the label picker and the
    /// bulk label actions.
    func tags(companyId: String) async throws -> Page<Tag> {
        try await api.get("/v1/tags", companyId: companyId)
    }

    /// THE one completion path (D14/T2): flip done on the SOURCE MESSAGE.
    /// Idempotent server-side; derived task done updates ride message.status.
    func setDone(companyId: String, messageId: String, done: Bool) async throws -> Message {
        try await api.patch(
            "/v1/messages/\(messageId)",
            body: JSONValue.object(["done": .bool(done)]),
            companyId: companyId
        )
    }

    /// D64: done for a task of either source (see `taskDoneRoute`).
    func setTaskDone(companyId: String, taskId: String, messageId: String?, done: Bool) async throws {
        try await writeTaskDone(
            api: api, companyId: companyId, taskId: taskId, messageId: messageId, done: done
        )
    }

    func members(companyId: String) async throws -> Page<Member> {
        try await api.get("/v1/members", companyId: companyId, cacheInMemory: true)
    }
}

struct ContactsApi: Sendable {
    static let defaultSort = "name"

    let api: ApiClient

    func contacts(
        companyId: String,
        q: String? = nil,
        cursor: String? = nil,
        limit: Int = 25,
        /// #459: read the digits in `q` as keypad letters too, so 2-6-2 finds
        /// "Bob". Opt-in, because in a search box "416" means an area code and
        /// quietly returning names as well would answer a question nobody asked.
        t9: Bool = false,
        /// #291: narrow to ONE answer in one of the workspace's own fields.
        /// Both halves or neither — the server refuses a field with no value,
        /// because "has any answer" and "has none" are different questions and
        /// guessing either would filter somebody's list by a rule they did not
        /// choose.
        field: String? = nil,
        value: String? = nil,
        /// #695: only contacts carrying this workspace tag.
        tagId: String? = nil,
        sort: String? = nil
    ) async throws -> Page<Contact> {
        try await api.get(
            "/v1/contacts",
            query: [
                "q": q,
                "cursor": cursor,
                "limit": String(limit),
                "t9": (t9 && !(q ?? "").isEmpty) ? "1" : nil,
                "field": field,
                // Sent even when empty: "" is a real answer on a custom field,
                // and dropping it would silently widen the list back to
                // everybody.
                "value": field != nil ? (value ?? "") : nil,
                "tag_id": tagId,
                "sort": sort
            ],
            companyId: companyId,
            cacheInMemory: cursor == nil && q == nil && field == nil && tagId == nil && sort == Self.defaultSort
        )
    }
}

struct NotificationsApi: Sendable {
    let api: ApiClient

    func feed(companyId: String, cursor: String? = nil) async throws -> Page<NotificationItem> {
        try await api.get(
            "/v1/notifications",
            query: ["cursor": cursor],
            companyId: companyId
        )
    }

    func unreadCount(companyId: String) async throws -> UnreadCount {
        try await api.get("/v1/notifications/unread-count", companyId: companyId)
    }

    func markAllRead(companyId: String) async throws -> MarkReadResult {
        try await api.post("/v1/notifications/mark-all-read", companyId: companyId)
    }
}

struct SearchApi: Sendable {
    let api: ApiClient

    func search(companyId: String, q: String, cursor: String? = nil) async throws -> SearchResult {
        try await api.get(
            "/v1/search",
            query: ["q": q, "cursor": cursor],
            companyId: companyId
        )
    }
}
