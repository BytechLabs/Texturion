package com.loonext.android.core.update

import com.loonext.android.ui.common.BesideOrUnderIfNeeded
import com.loonext.android.ui.common.IconSize
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.android.play.core.install.model.ActivityResult.RESULT_IN_APP_UPDATE_FAILED
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.SecondaryButton
import kotlinx.coroutines.launch

/**
 * #339: the two things we can say about an old build.
 *
 * [UpdateNotice]: a newer version exists and is worth having. One line above
 * the tab, which covers nothing and goes away when somebody says so.
 *
 * [Updates]: a full screen nobody can get past. D71 reserves it for security or
 * genuine incompatibility: for a plumber standing in a customer's basement,
 * being locked out is worse than almost any bug it would prevent. It always
 * names why and always offers the way out.
 */
@Composable
fun Updates(updates: UpdateRepository, play: PlayUpdates) {
    val scope = rememberCoroutineScope()
    val state by updates.state.collectAsStateWithLifecycle()
    val update = rememberUpdate(updates, play)
    LaunchedEffect(Unit) { updates.refresh() }
    LifecycleResumeEffect(Unit) {
        val look = scope.launch { play.look() }
        onPauseOrDispose { look.cancel() }
    }
    if (state.requirement == UpdateRequirement.BLOCK) UpdateBlock(state, update)
}

@Composable
fun UpdateNotice(updates: UpdateRepository, play: PlayUpdates) {
    val scope = rememberCoroutineScope()
    val state by updates.state.collectAsStateWithLifecycle()
    val inPlay by play.state.collectAsStateWithLifecycle()
    val update = rememberUpdate(updates, play)
    UpdateLine(state, inPlay, update) {
        updates.dismiss()
        scope.launch { play.dismiss() }
    }
}

/** Through Google Play where it can, and to the store where it can't. */
@Composable
private fun rememberUpdate(updates: UpdateRepository, play: PlayUpdates): () -> Unit {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    fun openStore() = openUpdate(context, updates.state.value.policy?.update_url)
    val question = rememberLauncherForActivityResult(StartIntentSenderForResult()) { answer ->
        when (answer.resultCode) {
            Activity.RESULT_OK -> play.accepted()
            RESULT_IN_APP_UPDATE_FAILED -> openStore()
            else -> {
                updates.dismiss()
                scope.launch { play.dismiss() }
            }
        }
    }
    return {
        scope.launch {
            val isRequired = updates.state.value.requirement == UpdateRequirement.BLOCK
            if (!play.start(question, isRequired)) openStore()
        }
    }
}

@Composable
internal fun UpdateLine(state: UpdateState, play: PlayUpdateState, onUpdate: () -> Unit, onDismiss: () -> Unit) {
    val isRecommended = state.requirement == UpdateRequirement.SOFT && !state.isDismissed
    if (if (play.isUnderway) play.isNoticeClosed else !isRecommended && !play.isOverlooked) return
    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BesideOrUnderIfNeeded(
                trail = { if (!play.isUnderway) SecondaryButton(onClick = onUpdate, compact = true) { Text(t("shell.updateAction")) } },
                modifier = Modifier.weight(1f),
                underBottom = 8.dp,
            ) { place ->
                Text(
                    // The server's reason when it gave one, as it wrote it: a copy
                    // of somebody else's sentence drifts.
                    if (play.isUnderway) t("shell.updateComing") else state.policy?.message ?: t("shell.updateReadyTitle"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = place.padding(vertical = 8.dp),
                )
            }
            IconButton(onClick = onDismiss) {
                Icon(
                    Icons.Outlined.Close,
                    contentDescription = t("shell.updateDismiss"),
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        }
    }
}

/**
 * The floor. No dismiss control, on purpose — a block somebody can tap past is
 * not a block. The version is shown because support's first question is "what
 * are you running", and the person is by construction unable to reach the
 * settings screen that would tell them.
 */
@Composable
internal fun UpdateBlock(state: UpdateState, onUpdate: () -> Unit) {
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier.fillMaxSize().systemBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(
                Icons.Outlined.Download,
                contentDescription = null,
                modifier = Modifier.size(40.dp),
            )
            Text(
                t("shell.updateBlockTitle"),
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 24.dp),
            )
            Text(
                state.policy?.message ?: t("shell.updateBlockBody"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 12.dp),
            )
            Button(
                onClick = onUpdate,
                modifier = Modifier.padding(top = 24.dp).fillMaxWidth().widthIn(max = 360.dp),
            ) {
                Text(t("shell.updateBlockAction"), textAlign = TextAlign.Center)
            }
            // #228: built with `if` rather than `?.let`, so both halves are
            // ordinary composable calls. The floor line only exists when the
            // policy named one.
            val minimumVersion = state.policy?.minimum_version
            Text(
                t("shell.updateVersion", "version" to BuildConfig.VERSION_NAME) +
                    if (minimumVersion != null) {
                        t("shell.updateMinimum", "version" to minimumVersion)
                    } else {
                        ""
                    },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 16.dp),
            )
        }
    }
}

/**
 * Open the store listing.
 *
 * Falls back to this app's own Play listing when the policy carries no URL,
 * and swallows the ActivityNotFoundException a device with no store throws —
 * a crash on the screen somebody is already stuck behind would be the worst
 * possible place for one.
 */
internal fun openUpdate(context: Context, url: String?) {
    val target = url?.takeIf { it.isNotBlank() }
        ?: "https://play.google.com/store/apps/details?id=${context.packageName}"
    try {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(target))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    } catch (_: ActivityNotFoundException) {
        // Nothing to open. The screen stays, which is still the honest state.
    }
}
