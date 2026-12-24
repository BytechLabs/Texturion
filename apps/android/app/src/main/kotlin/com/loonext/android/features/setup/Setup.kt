package com.loonext.android.features.setup

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Invite
import com.loonext.android.features.settings.NumberPick
import com.loonext.android.features.settings.PortabilityCheck
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.contentMaxWidth

/** A number at another carrier, checked and ready to bring over. */
internal data class MovingNumber(val e164: String, val check: PortabilityCheck)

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
    var company by remember { mutableStateOf<CompanyView?>(null) }
    var moving by remember { mutableStateOf<MovingNumber?>(null) }

    suspend fun save(name: String, number: NumberPick): CompanyView {
        val before = company ?: companyId?.let { repo.company(it) }
        if (before != null) return repo.updateUnpaidCompany(before, name, number).also { company = it }
        val id = repo.createCompany(name, number, locale)
        madeCompanyId = id
        onWorkspaceMade(id)
        return repo.company(id).also { company = it }
    }

    val undecided = (state as? RootState.NeedsWorkspace)?.takeUnless { wantsOwnBusiness }
    val closed = undecided?.takeIf { it.me.closed_workspaces.isNotEmpty() }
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
            onDone = {
                moving = null
                changesBusiness = false
            },
            onSignOut = onSignOut,
        )

        companyId == null || changesBusiness -> BusinessStep(
            repo = repo,
            company = company,
            onContinue = { name, number ->
                save(name, number)
                changesBusiness = false
            },
            onMoveNumber = { name, place, e164 ->
                changesBusiness = true
                val saved = save(name, place)
                val check = repo.checkPortability(saved.id, e164)
                if (check.portable) moving = MovingNumber(e164, check)
                check
            },
            onBack = when {
                companyId != null -> ({ changesBusiness = false })
                state is RootState.NeedsWorkspace &&
                    (state.invites.isNotEmpty() || state.me.closed_workspaces.isNotEmpty()) ->
                    ({ wantsOwnBusiness = false })
                else -> null
            },
            onSignOut = onSignOut,
        )

        else -> PlanStep(
            repo = repo,
            companyId = companyId,
            onLoaded = { company = it },
            onChangeNumber = { changesBusiness = true },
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
                modifier = Modifier.padding(top = 20.dp, bottom = 16.dp).semantics { heading() },
            )
            content()
        }
    }
    if (onRefresh == null) page() else RefreshBox(isRefreshing = false, onRefresh = onRefresh) { page() }
}
