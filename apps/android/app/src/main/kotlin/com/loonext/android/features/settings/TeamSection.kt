package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.timedText
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

internal val ASSIGNABLE_ROLES =
    listOf(MemberRole.MEMBER, MemberRole.ADMIN, MemberRole.READ_ONLY, MemberRole.BOOKKEEPER)

/** A link is passed around, so it never makes an admin. */
internal val LINK_ROLES = ASSIGNABLE_ROLES - MemberRole.ADMIN

/** Everything the team screen shows, loaded together. */
private data class TeamData(
    val members: List<Member>,
    /** null when the caller is a plain member (the invites list is admin+). */
    val invites: List<Invite>?,
    /** #332: who owns it, and any handover in flight. Everyone sees this. */
    val ownership: Ownership,
)

/**
 * #315: every role names itself. The `else -> "Member"` this replaced was a
 * catch-all, so a view-only teammate rendered as "Member" — the app telling
 * the owner the opposite of what they had set. An unknown role from a newer
 * server now reads as itself rather than as a role it is not.
 */
private fun roleLabelKey(role: String): String? = when (role) {
    MemberRole.OWNER -> "settingsMore.roleOwner"
    MemberRole.ADMIN -> "settingsMore.roleAdmin"
    MemberRole.MEMBER -> "settingsMore.roleMember"
    MemberRole.READ_ONLY -> "settingsMore.roleReadOnly"
    MemberRole.BOOKKEEPER -> "settingsMore.roleBookkeeper"
    else -> null
}

/**
 * One role, in one language. Written as a function of the locale rather than
 * only as a composable, because the confirmation a role change writes ("Sam is
 * now admin.") is composed inside a coroutine, where there is no composition to
 * read from — and the two must never be able to name the role differently.
 *
 * A role this build has never heard of reads as ITSELF, the server's own word.
 * Never a catch-all "Member": that is the app telling an owner the opposite of
 * what they set.
 */
internal fun roleLabelIn(locale: String?, role: String): String =
    roleLabelKey(role)?.let { AppStrings.translate(locale, it) }
        ?: role.replace('_', ' ').replaceFirstChar { it.uppercase() }

@Composable
internal fun roleLabel(role: String): String = roleLabelIn(LocalAppLocale.current, role)

/** What each assignable role is FOR, in the words an owner picking one uses. */
@Composable
private fun roleBlurb(role: String): String = when (role) {
    MemberRole.ADMIN -> t("settingsMore.roleAdminBlurb")
    MemberRole.READ_ONLY -> t("settingsMore.roleReadOnlyBlurb")
    MemberRole.BOOKKEEPER -> t("settingsMore.roleBookkeeperBlurb")
    else -> t("settingsMore.roleMemberBlurb")
}

/** #746: the one role control. The closed field shows the role's name; its description is in the open list. */
@Composable
internal fun RoleField(
    role: String,
    enabled: Boolean,
    roles: List<String> = ASSIGNABLE_ROLES,
    onSelect: (String) -> Unit,
) {
    Text(t("settingsMore.roleLabel"), style = MaterialTheme.typography.labelLarge)
    Spacer(Modifier.height(4.dp))
    SelectField(
        options = roles.map { SelectOption(it, roleLabel(it), roleBlurb(it)) },
        selected = role,
        onSelect = onSelect,
        enabled = enabled,
        label = t("settingsMore.roleLabel"),
        fillWidth = true,
    )
}

/**
 * Team (#157): who can see and answer your customers' texts. One list of people, whoever hasn't
 * joined yet included. Pressing somebody opens what can be changed about them.
 */
@Composable
fun TeamSection(
    scope: SettingsScope,
    company: CompanyView,
    onRefreshCompany: () -> Unit,
    onOpenPlans: () -> Unit,
) {
    val canManage = SettingsRoleGate.canManageTeam(scope.role)
    var refreshKey by remember { mutableIntStateOf(0) }
    // #176 cache-first: members + invites paint instantly from StoreCache
    // after the first in-process fetch; mutation-driven refreshKey bumps
    // revalidate silently.
    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.team(scope.companyId),
        refreshKey = refreshKey,
    ) {
        coroutineScope {
            val members = async { scope.repo.members(scope.companyId).data }
            val invites = async { if (canManage) scope.repo.invites(scope.companyId).data else null }
            val ownership = async { scope.repo.ownership(scope.companyId) }
            TeamData(members.await(), invites.await(), ownership.await())
        }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 2)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val data = current.value
            // Shown to everybody, a plain member included: a colleague is often
            // the first to notice a handover that is wrong (#332).
            val ownership = @Composable {
                OwnershipCard(scope, data.ownership, data.members, onChanged = { refreshKey++ })
            }
            val isChangingHands = data.ownership.pending != null
            if (isChangingHands) ownership()
            PeopleCard(scope, company, data.members, data.invites, onChanged = { refreshKey++ }, onOpenPlans)
            if (!isChangingHands) ownership()
            // D377: a crew of one has nobody to compare.
            val isOnOwn = data.members.count { it.deactivated_at == null } < 2
            if (scope.role == MemberRole.OWNER && (!isOnOwn || company.response_stats_per_member)) {
                CompanySwitchCard(
                    anchor = "team-results",
                    scope = scope,
                    settingKey = "response_stats_per_member",
                    saved = company.response_stats_per_member,
                    onByDefault = false,
                    label = t("settingsMore.teamResultsTitle"),
                    supporting = t("settingsMore.teamResultsBody"),
                    onCompanyUpdated = { onRefreshCompany() },
                )
            }
            if (scope.role == MemberRole.OWNER) {
                RequireTwoFactorCard(scope, company, onChanged = onRefreshCompany)
            }
        }
    }
}

/** Everybody on the team, whoever hasn't joined yet, and the one button that invites. */
@Composable
private fun PeopleCard(
    scope: SettingsScope,
    company: CompanyView,
    members: List<Member>,
    /** null when the reader can't manage the team. */
    invites: List<Invite>?,
    onChanged: () -> Unit,
    onOpenPlans: () -> Unit,
) {
    val active = members.filter { it.deactivated_at == null }
    val removed = members.filter { it.deactivated_at != null }
    val waiting = invites.orEmpty().filter { it.accepted_at == null && it.revoked_at == null }

    SettingsCard(anchor = "team-members") {
        active.forEachIndexed { index, member ->
            if (index > 0) RowDivider()
            key(member.id) { MemberRow(scope, member, teammates = active - member, onChanged) }
        }
        waiting.forEach { invite ->
            RowDivider()
            key(invite.id) { InviteRow(scope, company.name, invite, onChanged) }
        }
        Spacer(Modifier.height(16.dp))
        if (invites == null) {
            ReadOnlyLine(t("settingsMore.onlyAdminsInvite"))
        } else {
            SettingsRowAnchor("team-invites") {
                val seat = seatUsage(
                    activeMembers = countActiveMembers(members),
                    pendingInvites = pendingInviteCount(invites),
                    plan = company.plan,
                    // #392: the server's number wins, or an owner told they have room is then refused.
                    servedLimit = company.seat_limit,
                )
                if (seat.full) SeatsFull(seat, onOpenPlans) else InviteTeammate(scope, company.name, onChanged)
            }
        }
        if (removed.isNotEmpty()) RemovedMembers(removed)
    }
}

@Composable
private fun SeatsFull(seat: SeatUsage, onOpenPlans: () -> Unit) {
    Text(
        t(
            if (seat.canUpgrade) "settingsMore.seatsFull" else "settingsMore.seatsFullTopPlan",
            "limit" to seat.limit.toString(),
        ),
        style = MaterialTheme.typography.bodyMedium,
    )
    if (seat.canUpgrade) {
        Spacer(Modifier.height(8.dp))
        SecondaryButton(onClick = onOpenPlans) { Text(t("settingsMore.seePlans")) }
    }
}

/** People who left. Kept for the record and folded away: nothing can be done to them. */
@Composable
private fun RemovedMembers(members: List<Member>) {
    var isOpen by remember { mutableStateOf(false) }
    Spacer(Modifier.height(16.dp))
    FoldButton(
        label = t("settingsMore.removedCount", "count" to members.size.toString()),
        isOpen = isOpen,
        onToggle = { isOpen = !isOpen },
        compact = true,
    )
    if (!isOpen) return
    members.forEachIndexed { index, member ->
        if (index > 0) RowDivider()
        val name = member.display_name.ifBlank { t("settingsMore.teammate") }
        ItemRow(
            name,
            detail = timedText { time -> t("settingsMore.removedAgo", "ago" to time(member.deactivated_at)) },
            leading = { InitialsAvatar(name, size = 36.dp) },
        )
    }
}
