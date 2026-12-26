import type { MessageKey } from "@/i18n/provider";
import type { CompanyAiSettings } from "@/lib/api/types";

export interface LouSkill {
  name: MessageKey;
  /** Where to find it and what comes out. */
  how: MessageKey;
  /** The label of the button `how` names, read from the button itself. */
  button?: MessageKey;
  isOn: (settings: CompanyAiSettings) => boolean;
  turn: (on: boolean) => Partial<CompanyAiSettings>;
}

/** Everything Lou does, by its key in the usage report. */
export const LOU_SKILLS: Record<string, LouSkill> = {
  ask: {
    name: "shell.louAskName",
    how: "shell.louAskHow",
    isOn: (settings) => settings.ask_lou,
    turn: (on) => ({ ask_lou: on }),
  },
  suggest_reply: {
    name: "shell.louReplyName",
    how: "shell.louReplyHow",
    button: "thread.draftWithLou",
    isOn: (settings) => settings.suggest_replies,
    turn: (on) => ({ suggest_replies: on }),
  },
  thread_summary: {
    name: "shell.louCatchUpName",
    how: "shell.louCatchUpHow",
    button: "thread.catchMeUp",
    isOn: (settings) => settings.summarize_threads,
    turn: (on) => ({ summarize_threads: on }),
  },
  enrich: {
    name: "shell.louTaskName",
    how: "shell.louTaskHow",
    isOn: (settings) => settings.enrich_task_address || settings.enrich_task_due,
    turn: (on) => ({ enrich_task_address: on, enrich_task_due: on }),
  },
  voicemail_transcript: {
    name: "shell.louTranscriptName",
    how: "shell.louTranscriptHow",
    isOn: (settings) => settings.transcribe_voicemail,
    turn: (on) => ({ transcribe_voicemail: on }),
  },
  voicemail_intake: {
    name: "shell.louIntakeName",
    how: "shell.louIntakeHow",
    // Read out of the written voicemail, so it is on only while that is.
    isOn: (settings) => settings.voicemail_intake && settings.transcribe_voicemail,
    turn: (on) =>
      on
        ? { voicemail_intake: true, transcribe_voicemail: true }
        : { voicemail_intake: false },
  },
  call_wrapup: {
    name: "shell.louWrapupName",
    how: "shell.louWrapupHow",
    isOn: (settings) => settings.call_wrapup,
    turn: (on) => ({ call_wrapup: on }),
  },
};
