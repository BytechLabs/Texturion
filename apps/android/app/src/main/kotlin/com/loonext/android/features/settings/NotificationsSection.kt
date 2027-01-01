package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import com.loonext.android.ui.common.InlineError
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.features.notifications.NotificationPrefsCards
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.valueOrNull

/** LEAD_CHASE_WIDEN_MINUTES in packages/shared/src/lead-chase.ts, which Kotlin cannot import. */
private const val WIDEN_MINUTES = 5

/**
 * Settings > Notifications: how we reach this person, when push arrives, and for
 * owners and admins, what applies to the whole crew.
 */
@Composable
fun NotificationsSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    EmailReachabilityCard(scope)
    NotificationPrefsCards(scope)
    if (scope.role == "owner" || scope.role == "admin") {
        val saves = rememberSaves(scope.graph)
        val locale = LocalAppLocale.current
        var saving by remember { mutableStateOf(false) }
        val members = rememberCacheFirst(scope.graph.storeCache, CacheKeys.inboxMembers(scope.companyId)) {
            TaskMutations(scope.graph.api).members(scope.companyId).data
        }.valueOrNull().orEmpty()
        TeamNotificationsCard(company, hasTeammates = members.hasTeammates, enabled = !saving) { setting, on ->
            saving = true
            saves.launch {
                try {
                    val body = buildJsonObject { put(setting, on) }
                    onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
                } catch (cause: Exception) {
                    scope.showMessage(cause.userMessage(locale))
                } finally {
                    saving = false
                }
            }
        }
    }
}

/**
 * The two notification settings that apply to the whole crew. They sit in a card
 * of their own, away from the personal ones. For somebody who works alone it is only
 * the lock screen. [onSave] takes the setting's name on
 * the server and whether it is on.
 */
@Composable
internal fun TeamNotificationsCard(
    company: CompanyView,
    hasTeammates: Boolean,
    enabled: Boolean,
    onSave: (setting: String, on: Boolean) -> Unit,
) {
    SettingsCard(title = if (hasTeammates) t("settingsMore.notifTeamTitle") else null, anchor = "team-notifications") {
        if (hasTeammates) {
            LabeledSwitchRow(
                label = t("settingsMore.leadChaseLabel", "minutes" to "$WIDEN_MINUTES"),
                supporting = t("settingsMore.leadChaseSupporting"),
                checked = company.lead_chase_crew_enabled,
                enabled = enabled,
                onCheckedChange = { onSave("lead_chase_crew_enabled", it) },
            )
            HorizontalDivider(
                Modifier.padding(vertical = 8.dp),
                color = MaterialTheme.colorScheme.outlineVariant,
            )
        }
        LabeledSwitchRow(
            label = t("settingsMore.pushContentLabel"),
            supporting = t("settingsMore.pushContentSupporting"),
            checked = company.push_include_content,
            enabled = enabled,
            onCheckedChange = { onSave("push_include_content", it) },
        )
    }
}

/**
 * #386 — "we can't reach this address."
 *
 * A hard-bounced address is otherwise completely invisible to the person it
 * belongs to: their notifications simply stop, which is indistinguishable from
 * a quiet week. The point of this surface is that the failure becomes FIXABLE
 * rather than merely broken.
 *
 * Renders nothing when email is working. A false "we can't reach you" is worse
 * than none — it sends somebody to fix an address that was never broken.
 *
 * Same words as web and iOS, deliberately: this one explains why a person is
 * not hearing from us, and three wordings would be three different stories.
 */
@Composable
private fun EmailReachabilityCard(scope: SettingsScope) {
    val state = scope.me.email_state ?: return
    // Captured here rather than read inside the click handler: `t` is a
    // composable read, and the retry confirmation is written from a coroutine.
    val locale = LocalAppLocale.current
    val saves = rememberSaves(scope.graph)
    var cleared by remember { mutableStateOf(false) }
    var retrying by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    // The card is driven by the `me` loaded when settings opened, so after a
    // successful retry it hides itself rather than waiting for a refetch that
    // this screen has no trigger for. The server has already cleared it.
    if (cleared) return

    SettingsCard(
        title = t("settingsMore.emailUnreachableTitle", "email" to state.email),
    ) {
        if (state.fixable) {
            Text(
                t("settingsMore.emailBouncingBody"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            InlineError(error)
            Button(
                onClick = {
                    error = null
                    retrying = true
                    saves.launch {
                        try {
                            scope.repo.retryOwnEmail()
                            cleared = true
                            scope.showMessage(
                                AppStrings.translate(
                                    locale,
                                    "settingsMore.emailRetryQueued",
                                ),
                            )
                        } catch (cause: Exception) {
                            saves.say(cause.userMessage(locale)) { error = it }
                        } finally {
                            retrying = false
                        }
                    }
                },
                enabled = !retrying,
                modifier = Modifier.padding(top = 10.dp),
            ) {
                Text(
                    if (retrying) {
                        t("settingsMore.emailRetrying")
                    } else {
                        t("settingsMore.emailRetryAction")
                    },
                )
            }
        } else {
            // No button, on purpose. The address reported us as spam, and one
            // tap in our own app is not that person's consent to start again.
            Text(
                t("settingsMore.emailComplainedBody"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
