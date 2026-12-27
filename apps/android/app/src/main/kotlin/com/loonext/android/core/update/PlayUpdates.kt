package com.loonext.android.core.update

import android.content.Context
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.annotation.Keep
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.work.BackoffPolicy
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import com.google.android.play.core.ktx.requestAppUpdateInfo
import com.google.android.play.core.ktx.requestCompleteUpdate
import com.loonext.android.LoonextApp
import com.loonext.android.telephony.SoftphoneManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.concurrent.TimeUnit

data class PlayUpdateState(
    /** Google Play can bring a newer version while people go on working. */
    val isAvailable: Boolean = false,
    /** Play has known for a week, so this phone doesn't update by itself. */
    val isOverlooked: Boolean = false,
    /** On its way, or waiting until nobody uses the app. */
    val isUnderway: Boolean = false,
    val isNoticeClosed: Boolean = false,
)

/**
 * D263: a newer version downloads through Google Play while people work, and is
 * installed once they have left the app. Play asks for one yes, and nobody is
 * asked to restart anything.
 *
 * Most phones update overnight without any of this. Only one that hasn't for a
 * week is asked, and a no keeps it quiet for a week. An app that didn't come
 * from Play, or a phone without Play, gets no answer here and nothing changes.
 */
class PlayUpdates(
    private val manager: AppUpdateManager,
    private val dismissedAt: suspend () -> Long?,
    private val rememberDismissal: suspend (Long) -> Unit,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val _state = MutableStateFlow(PlayUpdateState())
    val state: StateFlow<PlayUpdateState> = _state.asStateFlow()

    suspend fun look() {
        val info = find()
        val isAvailable = info?.allows(AppUpdateType.FLEXIBLE) == true
        val isQuiet = dismissedAt()?.let { now() - it < WEEK_MS } == true
        val status = info?.installStatus()
        _state.update {
            it.copy(
                isAvailable = isAvailable,
                isOverlooked = isAvailable && !isQuiet && (info?.clientVersionStalenessDays() ?: 0) >= WEEK_DAYS,
                // Play can take a moment to start what was just accepted.
                isUnderway = status in UNDERWAY || (it.isUnderway && status == InstallStatus.UNKNOWN),
            )
        }
    }

    /** Opens Play's own question. False when Play can't do it on this phone, so the store has to. */
    suspend fun start(launcher: ActivityResultLauncher<IntentSenderRequest>, isRequired: Boolean): Boolean {
        val type = if (isRequired) AppUpdateType.IMMEDIATE else AppUpdateType.FLEXIBLE
        // Each answer from Play starts one update, so a second press needs a new one.
        val info = find()?.takeIf { it.allows(type) } ?: return false
        return manager.startUpdateFlowForResult(info, launcher, AppUpdateOptions.newBuilder(type).build())
    }

    fun accepted() = _state.update { it.copy(isOverlooked = false, isUnderway = true) }

    /** A no to the update, or only to being told about one that is on its way. */
    suspend fun dismiss() {
        if (_state.value.isUnderway) return _state.update { it.copy(isNoticeClosed = true) }
        _state.update { it.copy(isOverlooked = false) }
        rememberDismissal(now())
    }

    /**
     * Call it only while nobody has the app open: Play then installs without
     * showing anything. False while the download still runs.
     */
    suspend fun install(): Boolean {
        val status = find()?.installStatus()
        if (status == InstallStatus.DOWNLOADED) orNull { manager.requestCompleteUpdate() }
        return status == InstallStatus.DOWNLOADED || status !in UNDERWAY
    }

    private suspend fun find(): AppUpdateInfo? = orNull { manager.requestAppUpdateInfo() }

    /** Play answers with an error on a phone it doesn't serve. No update is worth a crash. */
    @Suppress("TooGenericExceptionCaught")
    private suspend fun <T> orNull(ask: suspend () -> T): T? = try {
        ask()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    private fun AppUpdateInfo.allows(type: Int): Boolean =
        updateAvailability() in OFFERED && installStatus() !in UNDERWAY && isUpdateTypeAllowed(type)

    private companion object {
        const val WEEK_DAYS = 7
        val WEEK_MS = TimeUnit.DAYS.toMillis(WEEK_DAYS.toLong())
        val OFFERED = setOf(UpdateAvailability.UPDATE_AVAILABLE, UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS)
        val UNDERWAY = setOf(InstallStatus.PENDING, InstallStatus.DOWNLOADING, InstallStatus.DOWNLOADED, InstallStatus.INSTALLING)
    }
}

@Keep
class InstallUpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        // Back in the app: leaving it again asks for this again.
        if (ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return Result.success()
        if (SoftphoneManager.peek()?.state?.value?.liveCalls?.isNotEmpty() == true) return Result.retry()
        val isDone = (applicationContext as LoonextApp).graph.playUpdates.install()
        return if (isDone) Result.success() else Result.retry()
    }
}

/**
 * Waits ten minutes after the app is left. The camera, a file picker and the
 * payment page all leave it too, and an install then would lose what they bring back.
 */
internal class InstallUpdateWhenAway(private val context: Context, private val updates: PlayUpdates) : DefaultLifecycleObserver {
    override fun onStop(owner: LifecycleOwner) {
        if (!updates.state.value.isUnderway) return
        val request = OneTimeWorkRequestBuilder<InstallUpdateWorker>()
            .setInitialDelay(AWAY_MINUTES, TimeUnit.MINUTES)
            .setBackoffCriteria(BackoffPolicy.LINEAR, AWAY_MINUTES, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("install-update", ExistingWorkPolicy.REPLACE, request)
    }

    private companion object {
        const val AWAY_MINUTES = 10L
    }
}
