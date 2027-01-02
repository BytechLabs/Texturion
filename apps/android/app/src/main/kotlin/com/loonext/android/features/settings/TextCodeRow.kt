package com.loonext.android.features.settings

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.res.ResourcesCompat
import com.loonext.android.R
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.features.compose.captureUri
import com.loonext.android.features.compose.newCapture
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.plainText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** D367: the QR code people scan to text one of this workspace's [numbers], oldest first. */
@Composable
internal fun TextCodeRow(company: CompanyView, numbers: List<PhoneNumberSummary>) {
    var isOpen by remember { mutableStateOf(false) }
    var chosen by remember { mutableStateOf<String?>(null) }
    val number = numbers.firstOrNull { it.id == chosen } ?: numbers.firstOrNull()
    val e164 = number?.number_e164 ?: return

    SettingsRowAnchor("text-code") {
        ItemRow(t("settings.textCodeTitle"), onOpen = { isOpen = true })
    }
    if (!isOpen) return
    SettingSheet(
        t("settings.textCodeTitle"),
        body = plainText(t("settings.textCodeHint")),
        onDismiss = { isOpen = false },
    ) {
        if (numbers.size > 1) {
            SelectField(
                options = numbers.map { SelectOption(it.id, formatPhone(it.number_e164), copyValue = it.number_e164) },
                selected = number.id,
                label = t("settings.textCodeNumber"),
                fillWidth = true,
                onSelect = { chosen = it },
            )
            Spacer(Modifier.height(16.dp))
        }
        // Its customers read it, so it speaks the language of the business.
        TextCodePicture(e164, AppStrings.translate(company.locale, "settings.textCodeWords"))
    }
}

/** The picture itself, so what is shared is what was seen. */
@Composable
private fun TextCodePicture(e164: String, words: String) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val label = formatPhone(e164)
    val picture = remember(e164, words) { drawTextCode(context, e164, words, label) } ?: return
    Image(
        picture.asImageBitmap(),
        contentDescription = t("settings.textCodeAlt", "number" to label),
        contentScale = ContentScale.FillWidth,
        modifier = Modifier.widthIn(max = 360.dp).fillMaxWidth().clip(MaterialTheme.shapes.medium),
    )
    Button(
        onClick = { coroutines.launch { sharePicture(context, picture, "qr-code-${e164.drop(2)}.png") } },
        modifier = Modifier.padding(top = 16.dp).fillMaxWidth(),
    ) { Text(t("settings.textCodeShare")) }
}

private const val SQUARE = 36
private const val MARGIN = 4 * SQUARE
private const val CODE = TEXT_CODE_SIZE * SQUARE
private const val WORDS_HEIGHT = 150
private const val WORDS_SIZE = 88f

/** What to do, the code, and the number for whoever would rather type it. Black on white, for paper. */
private fun drawTextCode(context: Context, e164: String, words: String, label: String): Bitmap? {
    val code = textCode(e164) ?: return null
    val picture = Bitmap.createBitmap(CODE + 2 * MARGIN, CODE + 2 * (MARGIN + WORDS_HEIGHT), Bitmap.Config.ARGB_8888)
    val paper = Canvas(picture).apply { drawColor(Color.WHITE) }
    val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.BLACK
        textAlign = Paint.Align.CENTER
        typeface = ResourcesCompat.getFont(context, R.font.golos_text)
        fontVariationSettings = "'wght' 600"
    }
    for ((row, line) in code.withIndex()) {
        for ((column, isDark) in line.withIndex()) {
            if (!isDark) continue
            val left = (MARGIN + column * SQUARE).toFloat()
            val top = (MARGIN + WORDS_HEIGHT + row * SQUARE).toFloat()
            paper.drawRect(left, top, left + SQUARE, top + SQUARE, ink)
        }
    }
    for ((line, middle) in listOf(words to MARGIN, label to picture.height - MARGIN)) {
        ink.textSize = WORDS_SIZE
        // French needs smaller letters, never squeezed ones.
        ink.textSize = WORDS_SIZE * (CODE / ink.measureText(line)).coerceAtMost(1f)
        paper.drawText(line, picture.width / 2f, middle - (ink.ascent() + ink.descent()) / 2, ink)
    }
    return picture
}

private suspend fun sharePicture(context: Context, picture: Bitmap, name: String) {
    val file = withContext(Dispatchers.IO) {
        newCapture(context, name)?.also { file ->
            file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    } ?: return
    val uri = captureUri(context, file)
    val send = Intent(Intent.ACTION_SEND)
        .setType("image/png")
        .putExtra(Intent.EXTRA_STREAM, uri)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // The share sheet draws the picture itself, and may only read it from here.
    send.clipData = ClipData.newRawUri(null, uri)
    try {
        context.startActivity(Intent.createChooser(send, null))
    } catch (_: ActivityNotFoundException) {
        // A stripped tablet can have no app that takes a picture.
    }
}
