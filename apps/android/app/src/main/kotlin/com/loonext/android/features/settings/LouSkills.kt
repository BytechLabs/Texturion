package com.loonext.android.features.settings

import com.loonext.android.core.model.CompanyAiSettings

internal class LouSkill(
    val name: String,
    /** Where to find it and what comes out. */
    val how: String,
    /** The label of the button [how] names, read from the button itself. */
    val button: String? = null,
    val isOn: (CompanyAiSettings) -> Boolean,
    val turn: (CompanyAiSettings, Boolean) -> CompanyAiSettings,
)

/** Everything Lou does, by its key in the usage report. */
internal val LOU_SKILLS: Map<String, LouSkill> = mapOf(
    "ask" to LouSkill(
        name = "shell.louAskName",
        how = "shell.louAskHow",
        isOn = { it.ask_lou },
        turn = { settings, on -> settings.copy(ask_lou = on) },
    ),
    "suggest_reply" to LouSkill(
        name = "shell.louReplyName",
        how = "shell.louReplyHow",
        button = "thread.draftWithLou",
        isOn = { it.suggest_replies },
        turn = { settings, on -> settings.copy(suggest_replies = on) },
    ),
    "thread_summary" to LouSkill(
        name = "shell.louCatchUpName",
        how = "shell.louCatchUpHow",
        button = "recordMenu.catchUp",
        isOn = { it.summarize_threads },
        turn = { settings, on -> settings.copy(summarize_threads = on) },
    ),
    "enrich" to LouSkill(
        name = "shell.louTaskName",
        how = "shell.louTaskHow",
        isOn = { it.enrich_task_address || it.enrich_task_due },
        turn = { settings, on -> settings.copy(enrich_task_address = on, enrich_task_due = on) },
    ),
    "voicemail_transcript" to LouSkill(
        name = "shell.louTranscriptName",
        how = "shell.louTranscriptHow",
        isOn = { it.transcribe_voicemail },
        turn = { settings, on -> settings.copy(transcribe_voicemail = on) },
    ),
    // Read out of the written voicemail, so it is on only while that is.
    "voicemail_intake" to LouSkill(
        name = "shell.louIntakeName",
        how = "shell.louIntakeHow",
        isOn = { it.voicemail_intake && it.transcribe_voicemail },
        turn = { settings, on ->
            settings.copy(voicemail_intake = on, transcribe_voicemail = on || settings.transcribe_voicemail)
        },
    ),
    "call_wrapup" to LouSkill(
        name = "shell.louWrapupName",
        how = "shell.louWrapupHow",
        isOn = { it.call_wrapup },
        turn = { settings, on -> settings.copy(call_wrapup = on) },
    ),
)
