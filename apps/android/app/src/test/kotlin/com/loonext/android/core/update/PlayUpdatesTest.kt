package com.loonext.android.core.update

import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityOptionsCompat
import androidx.test.core.app.ApplicationProvider
import com.google.android.play.core.appupdate.testing.FakeAppUpdateManager
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallErrorCode
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** D263: when somebody is asked about a newer version, and when it installs. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlayUpdatesTest {
    private val play = FakeAppUpdateManager(ApplicationProvider.getApplicationContext())
    private var dismissedAt: Long? = null
    private var today = 100L
    private val updates = PlayUpdates(play, { dismissedAt }, { dismissedAt = it }, { today * DAY })

    private object Sheet : ActivityResultLauncher<IntentSenderRequest>() {
        override val contract: ActivityResultContract<IntentSenderRequest, *> = ActivityResultContracts.StartIntentSenderForResult()
        override fun launch(input: IntentSenderRequest, options: ActivityOptionsCompat?) = Unit
        override fun unregister() = Unit
    }

    private fun newVersion(knownForDays: Int, type: Int = AppUpdateType.FLEXIBLE) {
        play.setUpdateAvailable(99, type)
        play.setClientVersionStalenessDays(knownForDays)
    }

    @Test
    fun `nobody is asked while the phone may still update by itself`() = runTest {
        newVersion(knownForDays = 6)
        updates.look()
        assertEquals(PlayUpdateState(isAvailable = true), updates.state.value)
    }

    @Test
    fun `a phone that hasn't updated for a week is asked, and a no is good for a week`() = runTest {
        newVersion(knownForDays = 7)
        updates.look()
        assertTrue(updates.state.value.isOverlooked)

        updates.dismiss()
        assertFalse(updates.state.value.isOverlooked)
        today += 6
        updates.look()
        assertFalse(updates.state.value.isOverlooked)
        today += 1
        updates.look()
        assertTrue(updates.state.value.isOverlooked)
    }

    @Test
    fun `it installs after the download, and not before`() = runTest {
        newVersion(knownForDays = 7)
        updates.look()
        assertTrue(updates.start(Sheet, isRequired = false))
        assertTrue(play.isConfirmationDialogVisible)
        play.userAcceptsUpdate()
        updates.accepted()
        assertEquals(PlayUpdateState(isAvailable = true, isUnderway = true), updates.state.value)
        updates.look()
        assertTrue(updates.state.value.isUnderway)

        play.downloadStarts()
        assertFalse(updates.install())
        assertFalse(play.isInstallSplashScreenVisible)
        updates.look()
        assertEquals(PlayUpdateState(isUnderway = true), updates.state.value)
        updates.dismiss()
        assertEquals(PlayUpdateState(isUnderway = true, isNoticeClosed = true), updates.state.value)
        assertEquals(null, dismissedAt)

        play.downloadCompletes()
        assertTrue(updates.install())
        assertTrue(play.isInstallSplashScreenVisible)
    }

    @Test
    fun `a download that failed is offered again, and nothing waits for it`() = runTest {
        newVersion(knownForDays = 7)
        updates.start(Sheet, isRequired = false)
        play.userAcceptsUpdate()
        play.downloadStarts()
        play.downloadFails()
        assertTrue(updates.install())
        updates.look()
        assertTrue(updates.state.value.isOverlooked)
    }

    @Test
    fun `a version that has to be installed fills the screen`() = runTest {
        newVersion(knownForDays = 0, type = AppUpdateType.IMMEDIATE)
        assertTrue(updates.start(Sheet, isRequired = true))
        assertTrue(play.isImmediateFlowVisible)
    }

    @Test
    fun `a phone Play doesn't serve is left alone, and the store takes over`() = runTest {
        newVersion(knownForDays = 30)
        play.setInstallErrorCode(InstallErrorCode.ERROR_APP_NOT_OWNED)
        updates.look()
        assertEquals(PlayUpdateState(), updates.state.value)
        assertFalse(updates.start(Sheet, isRequired = false))
        assertTrue(updates.install())
    }

    private companion object {
        const val DAY = 24 * 60 * 60 * 1000L
    }
}
