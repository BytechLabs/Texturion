package com.loonext.android.features.settings

import android.icu.text.ListFormatter
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberHoldings
import com.loonext.android.core.model.workers
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import java.util.Locale
import kotlinx.coroutines.CancellationException

/** Where somebody's open work goes. Null is nobody: then the crew sees it. */
data class HandOver(val to: String?)

internal val MemberHoldings?.any: Boolean get() = this != null && conversations + tasks > 0

/** Not knowing what somebody holds stops nothing: the work still goes to whoever is chosen. */
internal suspend fun SettingsScope.holdingsOf(member: Member): MemberHoldings? = try {
    repo.memberHoldings(companyId, member.id)
} catch (cause: CancellationException) {
    throw cause
} catch (_: Exception) {
    null
}

/** "Who takes over 1 conversation and 3 tasks?" Nothing for somebody without open work. */
@Composable
internal fun TakesOver(
    holdings: MemberHoldings?,
    /** Everybody else still on the team. */
    teammates: List<Member>,
    meUserId: String,
    selected: String?,
    enabled: Boolean,
    onSelect: (String?) -> Unit,
) {
    val work = openWork(holdings)
    if (work.isEmpty()) return
    val fallbackName = t("settingsMore.teammate")
    val question = t(
        "settingsMore.takesOver",
        "work" to ListFormatter.getInstance(Locale.forLanguageTag(LocalAppLocale.current)).format(work),
    )
    Spacer(Modifier.height(16.dp))
    Text(question, style = MaterialTheme.typography.labelLarge)
    Spacer(Modifier.height(6.dp))
    SelectField(
        options = teammates.workers().map { mate ->
            val name = mate.display_name.ifBlank { fallbackName }
            SelectOption<String?>(mate.user_id, if (mate.user_id == meUserId) t("settingsMore.nameYou", "name" to name) else name)
        } + SelectOption<String?>(null, t("settingsMore.nobodyYet")),
        selected = selected,
        onSelect = onSelect,
        label = question,
        enabled = enabled,
        fillWidth = true,
    )
}

@Composable
private fun openWork(holdings: MemberHoldings?): List<String> = listOfNotNull(
    holdings?.conversations?.takeIf { it > 0 }?.let { count ->
        t(if (count == 1) "domain.contactConversationOne" else "domain.contactConversationMany", "count" to count.toString())
    },
    holdings?.tasks?.takeIf { it > 0 }?.let { count ->
        t(if (count == 1) "settingsMore.taskOne" else "settingsMore.taskMany", "count" to count.toString())
    },
)
