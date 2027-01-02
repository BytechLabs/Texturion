import Foundation

struct Member: Codable, Sendable {
    let id: String
    let user_id: String
    let role: String
    let deactivated_at: String?
    let created_at: String
    @Default<DefaultEmptyString> var display_name: String
}

extension Array where Element == Member {
    /// Whether anybody else works here. Where nobody does, nothing offers to give work away, and
    /// no words speak of a crew (D336). An empty list is one that hasn't loaded, and counts as a
    /// crew, so a crew's screens never move once the names arrive.
    var hasTeammates: Bool {
        isEmpty || filter { $0.deactivated_at == nil }.count > 1
    }

    /// Who can be given work: a viewer and a bookkeeper can't do any. Somebody who has it already
    /// stays, to be taken off.
    func workers(onIt: [String] = []) -> [Member] {
        filter {
            $0.deactivated_at == nil
                && (MemberRole.has($0.role, Capability.conversationsNote) || onIt.contains($0.user_id))
        }
    }
}

/// The open work somebody holds: what needs a new person when they leave.
struct MemberHoldings: Codable, Sendable {
    @Default<DefaultZero> var conversations: Int
    @Default<DefaultZero> var tasks: Int
}

struct Invite: Codable, Sendable {
    let id: String
    let company_id: String
    /// Empty while the invite is a link nobody has used.
    let email: String
    let role: String
    let invited_by: String
    let expires_at: String
    let accepted_at: String?
    let revoked_at: String?
    let created_at: String
    /// POST /v1/invites only: false = send failed, fall back to Copy link.
    let email_sent: Bool?
    /// GET /v1/invites/mine only: inviting company's name for the banner.
    let company_name: String?
    /// #521: why this person was being added, in the inviter's words. Written
    /// once, when the invite is sent, and readable afterwards because there is
    /// no edit path: the only way to check what you said is to see it.
    let note: String?
    /// #722: What this member may do to the invite now (revoke). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    /// `link` for one the inviter passes on themselves; nil from an older API.
    var kind: String? = nil
    /// The link itself, only in the answer that made it: nothing can read it back later.
    var link: String? = nil
    /// D237: what they can do on the numbers somebody chose for them, by number id.
    var numbers: [String: String]? = nil
    /// Who a link is for, in the inviter's words.
    var name: String? = nil

    var isLink: Bool { kind == "link" }
}

/// GET /v1/me/joining-note (#521): what this member was told about why they
/// were added, in the words of whoever added them.
///
/// `{ note: null, from: null }` is the ORDINARY answer, not a failure. Every
/// membership predating the field, every owner who made their own workspace and
/// every invite sent without a note gets it, so a caller treats "nothing to
/// say" as a thing to say nothing about.
///
/// `from` can be null while `note` is not: the display name is looked up
/// best-effort and an unattributed note is still a person's words.
struct JoiningNote: Codable, Sendable {
    let note: String?
    let from: String?
}

/// POST /v1/invites/accept response (member row + company_id).
struct AcceptedInvite: Codable, Sendable {
    let id: String
    let user_id: String
    let role: String
    let deactivated_at: String?
    let created_at: String
    let company_id: String
}
