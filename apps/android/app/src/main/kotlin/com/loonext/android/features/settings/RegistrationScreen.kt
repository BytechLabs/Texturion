package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** Registering the business with US carriers, on a page of its own. */
@Composable
fun RegistrationScreen(graph: AppGraph, companyId: String, me: Me, modifier: Modifier = Modifier) {
    val repo = graph.settingsRepo
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val saves = rememberSaves(graph)
    val snackbar = remember { SnackbarHostState() }
    val scope = remember(graph, companyId, me) {
        SettingsScope(
            graph = graph,
            repo = repo,
            companyId = companyId,
            me = me,
            role = me.memberships.firstOrNull { it.company_id == companyId }?.role,
            showMessage = { message -> saves.say(message) { coroutines.launch { snackbar.showSnackbar(it) } } },
        )
    }
    var refreshKey by remember { mutableIntStateOf(0) }
    var loaded by remember { mutableStateOf<LoadState<Pair<CompanyView, RegistrationDetailPair>>>(LoadState.Loading) }

    LaunchedEffect(companyId, refreshKey) {
        try {
            loaded = coroutineScope {
                val company = async { repo.company(companyId) }
                val registration = async { repo.registration(companyId) }
                LoadState.Ready(company.await() to registration.await())
            }
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if (loaded.valueOrNull() == null) loaded = LoadState.Failed(cause.userMessage(locale))
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { if (it.event == "registration.updated") refreshKey++ }
    }

    Box(modifier.fillMaxSize()) {
        when (val current = loaded) {
            is LoadState.Loading -> CenteredLoading()
            is LoadState.Failed -> LoadError(
                current.message,
                onRetry = {
                    loaded = LoadState.Loading
                    refreshKey++
                },
            )
            is LoadState.Ready -> {
                val (company, registration) = current.value
                Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                ) {
                    if (showsRegistrationIntro(scope, company, registration)) {
                        Text(
                            t("settingsMore.textingRegistrationDesc"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(bottom = 12.dp),
                        )
                    }
                    RegistrationSteps(scope, company, registration, onChanged = { refreshKey++ }, startsOpen = true)
                }
            }
        }
        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
    }
}
