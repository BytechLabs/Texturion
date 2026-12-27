package com.loonext.android.ui.common

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import java.io.File

/** Android's config_prefDialogWidth, which a dialog takes on a phone when its content fits. */
private const val DIALOG_WIDTH_DP = 320

/**
 * The activity, with any sheet or menu window drawn over it. `captureToImage` reads the
 * activity's window for those too, so they are drawn from their own views.
 */
fun AndroidComposeTestRule<*, out ComponentActivity>.pictureOfAllWindows(): Bitmap {
    val roots = onAllNodes(isRoot()).fetchSemanticsNodes().map { it.root as? View }
    val windowOf = roots.map { it?.rootView }
    val screen = activity.window.decorView
    val image = onAllNodes(isRoot())[windowOf.indexOf(screen)].captureToImage().asAndroidBitmap()
    val over = windowOf.filterNotNull().distinct().filter { it != screen }
    if (over.isEmpty()) return image
    // The other windows count from the top of the screen, which the activity's picture leaves out.
    val top = IntArray(2).also { roots[windowOf.indexOf(screen)]?.getLocationOnScreen(it) }[1]
    val page = image.copy(Bitmap.Config.ARGB_8888, false)
    val base = Bitmap.createBitmap(page.width, maxOf(page.height + top, over.maxOf { it.height }), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(base)
    canvas.drawBitmap(page, 0f, top.toFloat(), null)
    runOnUiThread {
        over.forEach { window ->
            val at = IntArray(2).also(window::getLocationOnScreen)
            // Nothing lays a dialog's own window out here, so it is dimmed and centred as a phone does.
            val params = window.layoutParams as? WindowManager.LayoutParams
            val isDialog = params?.type == WindowManager.LayoutParams.TYPE_APPLICATION &&
                window.height < base.height - top
            if (isDialog) {
                val widest = (DIALOG_WIDTH_DP * activity.resources.displayMetrics.density).toInt()
                if (window.width > widest) {
                    window.measure(
                        View.MeasureSpec.makeMeasureSpec(widest, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(base.height, View.MeasureSpec.AT_MOST),
                    )
                    window.layout(0, 0, window.measuredWidth, window.measuredHeight)
                }
                canvas.drawColor(android.graphics.Color.argb(0.6f, 0f, 0f, 0f))
                at[0] = (base.width - window.width) / 2
                at[1] = (base.height - window.height) / 2
            }
            canvas.save()
            canvas.translate(at[0].toFloat(), at[1].toFloat())
            window.draw(canvas)
            canvas.restore()
        }
    }
    return Bitmap.createBitmap(base, 0, top, base.width, base.height - top)
}

/** Keeps that picture with the build's own, for a pull request. */
fun AndroidComposeTestRule<*, out ComponentActivity>.keepPicture(name: String) {
    waitForIdle()
    val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
    file.outputStream().use { pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
}
