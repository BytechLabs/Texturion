package com.loonext.android.core.model

import kotlinx.serialization.Serializable

@Serializable
data class Member(
    val id: String,
    val user_id: String,
    val role: String,
    val deactivated_at: String? = null,
    val created_at: String,
    val display_name: String = "",
)

/**
 * Whether anybody else works here. Where nobody does, nothing offers to give work away, and
 * no words speak of a crew (D336). An empty list is one that hasn't loaded, and counts as a crew,
 * so a crew's screens never move once the names arrive.
 */
val List<Member>.hasTeammates: Boolean
    get() = isEmpty() || count { it.deactivated_at == null } > 1

/** Who can be given work: a viewer and a bookkeeper can't do any. Somebody who has it already stays, to be taken off. */
fun List<Member>.workers(onIt: Collection<String?> = emptyList()): List<Member> = filter {
    it.deactivated_at == null && (MemberRole.has(it.role, Capability.CONVERSATIONS_NOTE) || it.user_id in onIt)
}

/** The open work somebody holds: what needs a new person when they leave. */
@Serializable
data class MemberHoldings(
    val conversations: Int = 0,
    val tasks: Int = 0,
)

@Serializable
data class Invite(
    val id: String,
    val company_id: String,
    /** Empty while the invite is a link nobody has used. */
    val email: String,
    /** Who a link is for, in the inviter's words. */
    val name: String? = null,
    val role: String,
    val invited_by: String,
    val expires_at: String,
    val accepted_at: String? = null,
    val revoked_at: String? = null,
    val created_at: String,
    /**
     * #521: why the inviter said they were adding this person, or null when
     * they said nothing, which is most invites. Written once, at invite time:
     * the words went out in an email somebody has already read, so there is no
     * edit path for them here or on the server.
     */
    val note: String? = null,
    /** `link` for one the inviter passes on themselves; null from an older API. */
    val kind: String? = null,
    /** The link itself, only in the answer that made it: nothing can read it back later. */
    val link: String? = null,
    /** POST /v1/invites only: false = send failed, fall back to Copy link. */
    val email_sent: Boolean? = null,
    /** D237: what they can do on the numbers somebody chose for them, by number id. */
    val numbers: Map<String, String> = emptyMap(),
    /** GET /v1/invites/mine only: inviting company's name for the banner. */
    val company_name: String? = null,
    /** #722: what this member may do to the invite now (revoke); null from an older API. */
    val allowed_actions: List<String>? = null,
) {
    val isLink: Boolean get() = kind == "link"
}

/** POST /v1/invites/accept response (member row + company_id). */
@Serializable
data class AcceptedInvite(
    val id: String,
    val user_id: String,
    val role: String,
    val deactivated_at: String? = null,
    val created_at: String,
    val company_id: String,
)
