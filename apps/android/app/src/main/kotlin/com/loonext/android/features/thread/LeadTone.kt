package com.loonext.android.features.thread

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme

/** Which kind of thing the line under the name leads with, told by its colour before a word is read (D245). */
internal enum class LeadTone { GOOD, TODAY, FAILED, LATE, NOTE, PLAIN }

internal class ToneColors(val fill: Color, val ink: Color)

@Composable
internal fun LeadTone.colors(): ToneColors {
    val dark = isDarkTheme()
    val scheme = MaterialTheme.colorScheme
    return when (this) {
        LeadTone.GOOD -> ToneColors(bubbleInColor(), scheme.onSurface)
        LeadTone.TODAY -> if (dark) ToneColors(BrandColor.DarkToday, BrandColor.Ink) else ToneColors(BrandColor.Ink, BrandColor.Paper)
        LeadTone.FAILED -> if (dark) ToneColors(BrandColor.DarkFailed, BrandColor.Ink) else ToneColors(BrandColor.Failed, BrandColor.FailedInk)
        LeadTone.LATE -> if (dark) ToneColors(BrandColor.DarkLate, BrandColor.DarkLateInk) else ToneColors(BrandColor.Late, BrandColor.LateInk)
        LeadTone.NOTE -> ToneColors(NoteYellow.fill(), NoteYellow.ink())
        LeadTone.PLAIN -> ToneColors(scheme.surface, scheme.onSurface)
    }
}

/** What the customer said, on their side of the conversation. */
@Composable
internal fun bubbleInColor(): Color = if (isDarkTheme()) BrandColor.DarkBubbleIn else BrandColor.BubbleIn

/** Behind the texts. */
@Composable
internal fun talkColor(): Color = if (isDarkTheme()) BrandColor.DarkTalk else BrandColor.Talk

/** The crew's own: a note where it was written, and the box while one is typed. */
internal object NoteYellow {
    @Composable
    fun fill(): Color = if (isDarkTheme()) BrandColor.DarkNote else BrandColor.Note

    @Composable
    fun ink(): Color = if (isDarkTheme()) BrandColor.DarkNoteInk else BrandColor.NoteInk

    /** Where the words go. */
    @Composable
    fun field(): Color = if (isDarkTheme()) BrandColor.DarkNoteField else BrandColor.NoteField
}
