package com.loonext.android.features.setup

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Invite
import com.loonext.android.features.settings.NumberPick
import com.loonext.android.features.settings.PortRequest
import com.loonext.android.features.settings.PortabilityCheck
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.contentMaxWidth
import com.loonext.android.ui.common.formatPhone

private const val SUPPORT_EMAIL = "support@loonext.com"

/** A number at another carrier, checked and ready to bring over. */
internal data class MovingNumber(val e164: String, val check: PortabilityCheck)

private enum class BusinessPage { NAME, NUMBER, OWN_NUMBER }

/** What a signed-in person sees until they're in a workspace that pays: reopen theirs, join a team, or set up a business. */
@Composable
internal fun Setup(
    repo: SettingsRepository,
    state: RootState.NeedsSetup,
    /** Makes a new workspace the active one, which moves [state] on. */
    onWorkspaceMade: suspend (companyId: String) -> Unit,
    onJoin: (Invite, name: String) -> Unit,
    onReopen: (companyId: String) -> Unit,
    onRecheck: suspend () -> Unit,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    var madeCompanyId by rememberSaveable { mutableStateOf<String?>(null) }
    val companyId = (state as? RootState.NeedsCheckout)?.companyId ?: madeCompanyId
    var wantsOwnBusiness by rememberSaveable { mutableStateOf(false) }
    var changesBusiness by rememberSaveable { mutableStateOf(false) }
    var page by rememberSaveable { mutableStateOf(BusinessPage.NAME) }
    var name by rememberSaveable { mutableStateOf("") }
    var pick by rememberSaveable { mutableStateOf<NumberPick?>(null) }
    var ownNumber by rememberSaveable { mutableStateOf("") }
    var company by remember { mutableStateOf<CompanyView?>(null) }
    var moving by remember { mutableStateOf<MovingNumber?>(null) }
    /** The request to move a number that a new choice replaces. */
    var oldPort by remember { mutableStateOf<PortRequest?>(null) }

    suspend fun withdrawOldPort() {
        val port = oldPort ?: return
        repo.cancelPort(requireNotNull(companyId), port.id)
        oldPort = null
    }

    suspend fun save(number: NumberPick): CompanyView {
        val before = company ?: companyId?.let { repo.company(it) }
        if (before != null) return repo.updateUnpaidCompany(before, name.trim(), number).also { company = it }
        val id = repo.createCompany(name.trim(), number, locale)
        madeCompanyId = id
        onWorkspaceMade(id)
        return repo.company(id).also { company = it }
    }

    val undecided = (state as? RootState.NeedsWorkspace)?.takeUnless { wantsOwnBusiness }
    val closed = undecided?.takeIf { it.me.closed_workspaces.isNotEmpty() || it.me.locked_workspaces.isNotEmpty() }
    val invited = undecided?.takeIf { it.invites.isNotEmpty() }
    val movingNumber = moving
    when {
        closed != null -> ClosedStep(
            step = closed,
            onReopen = onReopen,
            onJoin = onJoin,
            onStartNew = { wantsOwnBusiness = true },
            onRefresh = onRefresh,
            onSignOut = onSignOut,
        )

        invited != null -> InvitedStep(
            step = invited,
            onJoin = onJoin,
            onSetUpOwn = { wantsOwnBusiness = true },
            onRefresh = onRefresh,
            onSignOut = onSignOut,
        )

        movingNumber != null -> MoveNumberStep(
            repo = repo,
            moving = movingNumber,
            company = requireNotNull(company),
            authorizedPerson = state.me.display_name,
            onBack = { moving = null },
            onBeforeSave = ::withdrawOldPort,
            onDone = {
                moving = null
                changesBusiness = false
            },
            onSignOut = onSignOut,
        )

        companyId == null || changesBusiness -> when (page) {
            BusinessPage.NAME -> NameStep(
                name = name,
                onName = { name = it },
                onContinue = { page = BusinessPage.NUMBER },
                canJoinTeam = companyId == null,
                onBack = { wantsOwnBusiness = false }.takeIf { companyId == null && wantsOwnBusiness },
                onSignOut = onSignOut,
            )

            BusinessPage.NUMBER -> NumberStep(
                repo = repo,
                pick = pick,
                onPick = { pick = it },
                onContinue = { number ->
                    withdrawOldPort()
                    save(number)
                    changesBusiness = false
                },
                onUseOwn = { page = BusinessPage.OWN_NUMBER },
                onBack = { page = BusinessPage.NAME },
                onSignOut = onSignOut,
            )

            BusinessPage.OWN_NUMBER -> OwnNumberStep(
                repo = repo,
                number = ownNumber,
                onNumber = { ownNumber = it },
                onMove = { place, e164 ->
                    changesBusiness = true
                    val saved = save(place)
                    val check = repo.checkPortability(saved.id, e164)
                    if (check.portable) moving = MovingNumber(e164, check)
                    check
                },
                onBack = { page = BusinessPage.NUMBER },
                onSignOut = onSignOut,
            )
        }

        else -> PlanStep(
            repo = repo,
            companyId = companyId,
            onLoaded = { loaded, port ->
                company = loaded
                oldPort = port
                name = loaded.name
                pick = NumberPick(loaded.country, loaded.requested_area_code, loaded.chosen_number_e164)
                if (port != null) ownNumber = formatPhone(port.phone_e164)
            },
            onChangeNumber = {
                page = BusinessPage.NUMBER
                changesBusiness = true
            },
            onRecheck = onRecheck,
            onSignOut = onSignOut,
        )
    }
}

/** One step of setting up a business: its title, its fields, and a way back or out on top. */
@Composable
internal fun SetupPage(
    title: String,
    onSignOut: () -> Unit,
    onBack: (() -> Unit)? = null,
    onRefresh: (() -> Unit)? = null,
    note: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    BackHandler(enabled = onBack != null) { onBack?.invoke() }
    val page = @Composable {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .contentMaxWidth(460.dp)
                .statusBarsPadding()
                .padding(horizontal = 20.dp, vertical = 12.dp),
        ) {
            Box(Modifier.fillMaxWidth()) {
                if (onBack != null) {
                    PaperIconButton(Icons.AutoMirrored.Outlined.ArrowBack, t("common.back"), onClick = onBack)
                }
                SecondaryButton(onClick = onSignOut, modifier = Modifier.align(Alignment.CenterEnd), compact = true) {
                    Text(t("shell.signOut"))
                }
            }
            Text(
                title,
                style = MaterialTheme.typography.headlineMedium,
                modifier = Modifier.padding(top = 20.dp).semantics { heading() },
            )
            if (note != null) {
                Text(
                    note,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            Spacer(Modifier.height(16.dp))
            content()
            NeedHelp()
        }
    }
    if (onRefresh == null) page() else RefreshBox(isRefreshing = false, onRefresh = onRefresh) { page() }
}

/** For whoever is stuck: there is no workspace yet to write to us from. */
@Composable
private fun NeedHelp() {
    val underlined = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
    Text(
        buildAnnotatedString {
            append(t("setup.needHelp") + " ")
            withLink(LinkAnnotation.Url("mailto:$SUPPORT_EMAIL", underlined)) { append(SUPPORT_EMAIL) }
            append(".")
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 24.dp),
    )
}
