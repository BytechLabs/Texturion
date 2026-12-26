import Foundation

struct LouSkill: Sendable {
    let name: String
    /// Where to find it and what comes out.
    let how: String
    /// The label of the button `how` names, read from the button itself.
    var button: String?
    let isOn: @Sendable (CompanyAiSettings) -> Bool
    let turn: @Sendable (inout CompanyAiSettings, Bool) -> Void
}

/// Everything Lou does, by its key in the usage report.
let louSkills: [String: LouSkill] = [
    "ask": LouSkill(
        name: "shell.louAskName",
        how: "shell.louAskHow",
        isOn: { $0.ask_lou },
        turn: { $0.ask_lou = $1 }
    ),
    "suggest_reply": LouSkill(
        name: "shell.louReplyName",
        how: "shell.louReplyHow",
        button: "thread.draftWithLou",
        isOn: { $0.suggest_replies },
        turn: { $0.suggest_replies = $1 }
    ),
    "thread_summary": LouSkill(
        name: "shell.louCatchUpName",
        how: "shell.louCatchUpHow",
        button: "recordMenu.catchUp",
        isOn: { $0.summarize_threads },
        turn: { $0.summarize_threads = $1 }
    ),
    "enrich": LouSkill(
        name: "shell.louTaskName",
        how: "shell.louTaskHow",
        isOn: { $0.enrich_task_address || $0.enrich_task_due },
        turn: { settings, on in
            settings.enrich_task_address = on
            settings.enrich_task_due = on
        }
    ),
    "voicemail_transcript": LouSkill(
        name: "shell.louTranscriptName",
        how: "shell.louTranscriptHow",
        isOn: { $0.transcribe_voicemail },
        turn: { $0.transcribe_voicemail = $1 }
    ),
    // Read out of the written voicemail, so it is on only while that is.
    "voicemail_intake": LouSkill(
        name: "shell.louIntakeName",
        how: "shell.louIntakeHow",
        isOn: { $0.voicemail_intake && $0.transcribe_voicemail },
        turn: { settings, on in
            settings.voicemail_intake = on
            if on { settings.transcribe_voicemail = true }
        }
    ),
    "call_wrapup": LouSkill(
        name: "shell.louWrapupName",
        how: "shell.louWrapupHow",
        isOn: { $0.call_wrapup },
        turn: { $0.call_wrapup = $1 }
    ),
]
