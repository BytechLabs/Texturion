import Foundation

struct SearchContactConversation: Codable, Sendable {
    let id: String
    let status: String
    let last_message_at: String?
}

struct SearchContactHit: Codable, Sendable {
    let id: String
    let name: String?
    let phone_e164: String
    let conversation: SearchContactConversation?
    let matched_line: String?
    var opted_out: Bool?
}

struct SearchConversationHit: Codable, Sendable {
    let id: String
    let status: String
    @Default<DefaultFalse> var is_spam: Bool
    var opted_out: Bool?
    let last_message_at: String
    let contact: ContactSummary
    let matched_message_id: String
    let matched_at: String
    let direction: String
    let snippet: String
}

struct SearchTaskHit: Codable, Sendable {
    let id: String
    let title: String
    let conversation_id: String?
    @Default<DefaultFalse> var done: Bool
    let matched_at: String
    /// #690: the task number, nil from a server that predates numbers.
    var number: Int? = nil
    /// The line it was found by: a note on it, its description or address. Nil when the title says it.
    var matched_line: String? = nil
}

struct SearchAttachmentHit: Codable, Sendable {
    let id: String
    let file_name: String
    let owner_type: String
    let conversation_id: String?
    let content_type: String?
    let created_at: String
}

struct SearchTemplateHit: Codable, Sendable {
    let id: String
    let name: String
    let snippet: String
}

/// #409: a voicemail transcript hit. `call_session_id` is the #336 permalink
/// key, so a result has somewhere to land — without it the best it could do is
/// drop the reader on the calls list to scroll.
struct SearchVoicemailHit: Codable, Sendable {
    let id: String
    let call_session_id: String
    let contact_id: String?
    let caller_e164: String?
    let started_at: String
    let snippet: String
}

/// GET /v1/search — conversations paginate; other arms first-page-only.
struct SearchResult: Codable, Sendable {
    @Default<DefaultEmptyList<SearchConversationHit>> var conversations: [SearchConversationHit]
    @Default<DefaultEmptyList<SearchContactHit>> var contacts: [SearchContactHit]
    @Default<DefaultEmptyList<SearchTaskHit>> var tasks: [SearchTaskHit]
    @Default<DefaultEmptyList<SearchAttachmentHit>> var attachments: [SearchAttachmentHit]
    @Default<DefaultEmptyList<SearchTemplateHit>> var templates: [SearchTemplateHit]
    /// `@Default` rather than a bare `= []`: a default VALUE on a
    /// non-Optional does not make the Codable key optional, and a Worker that
    /// predates #409 omits this arm entirely.
    @Default<DefaultEmptyList<SearchVoicemailHit>> var voicemails: [SearchVoicemailHit]
    let next_cursor: String?
}
