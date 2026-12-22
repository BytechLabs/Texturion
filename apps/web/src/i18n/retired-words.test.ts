import { describe, expect, it } from "vitest";

import { EN, FR_CA } from "./catalog";

/**
 * One word per thing. A task's labels and a conversation's tags are the same
 * list (`task_tags` takes its values from the workspace's tag vocabulary), so
 * English says "tag" everywhere. This reads every English value and fails when
 * "label" or "labels" appears, unless the key is named below with the reason
 * its word means something else.
 *
 * The roster is closed: an entry whose value no longer says "label" FAILS, so
 * it cannot outlive the copy it excuses.
 */
const LABEL_WORD = /\blabels?\b/i;

/** `section.key` to why "label" is the right word there. */
const OTHER_MEANINGS: Record<string, string> = {
  "appShell.screeningOffDetail": "a caller-ID flag on a suspicious call, not a tag",
  "appShell.screeningFlagLabel": "call screening flags a call with a caller-ID label",
  "contacts.fieldLabel": "the name of a custom field's label",
  "contacts.vcardParameterNote": "a vCard line carries a label parameter (TEL;TYPE), a file-format term",
};

/** Placeholders such as `{label}` name a variable, not a word the reader sees. */
function readable(value: string): string {
  return value.replaceAll(/\{[A-Za-z0-9_]+\}/g, "");
}

function entries(catalog: object = EN): [string, string][] {
  const out: [string, string][] = [];
  for (const [section, keys] of Object.entries(catalog)) {
    for (const [key, value] of Object.entries(keys as Record<string, unknown>)) {
      if (typeof value === "string") out.push([`${section}.${key}`, value]);
    }
  }
  return out;
}

/**
 * "Thread" is retired for "conversation" (the same record the menus call a
 * conversation), and "line" meaning a phone line is retired for "number".
 * "Line" keeps its other meanings (a line of text, "Line of work", `{line}`), so
 * the bare word is NOT banned: the phone-line check matches the phrases a phone
 * line turns up in. Same closed roster as the label check above.
 */
const THREAD_WORD = /\bthreads?\b/i;
const PHONE_LINE =
  /\b(?:(?:this|that|each|every)\s+line\b|(?:business|phone|shop|office|field|shared)\s+lines?\b|(?:this|that|a|the)\s+line's|the\s+line\s+(?:you|they)\b|line\s+(?:busy|paused|ready)\b|on\s+the\s+line\b)/i;

/** `section.key` to why "thread" is the right word there. */
const THREAD_OTHER_MEANINGS: Record<string, string> = {};

const LINE_EXCEPTIONS: Record<string, string> = {
  "appShell.aiCatchupBoundary": "every line of a catch-up is a line of text quoting a message",
  "shell.phoneLine": "#877 groups Messages and Calls by phone line",
  "shell.phoneLineNamed": "#877 names the selected phone line in the rail",
  "shell.allPhoneLines": "#877 filters Lou activity locally",
};

describe("English says conversation, not thread", () => {
  const all = entries();

  it("no value calls a conversation a thread", () => {
    const offenders = all
      .filter(([key, value]) => THREAD_WORD.test(readable(value)) && !(key in THREAD_OTHER_MEANINGS))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });

  it("every named exception still says thread", () => {
    const byKey = new Map(all);
    const stale = Object.keys(THREAD_OTHER_MEANINGS).filter((key) => {
      const value = byKey.get(key);
      return value === undefined || !THREAD_WORD.test(readable(value));
    });
    expect(stale).toEqual([]);
  });
});

describe("English says number, not line, for a phone line", () => {
  const all = entries();

  it("no value calls a phone number a line", () => {
    const offenders = all
      .filter(([key, value]) => PHONE_LINE.test(readable(value)) && !(key in LINE_EXCEPTIONS))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });

  it("every named exception still matches", () => {
    const byKey = new Map(all);
    const stale = Object.keys(LINE_EXCEPTIONS).filter((key) => {
      const value = byKey.get(key);
      return value === undefined || !PHONE_LINE.test(readable(value));
    });
    expect(stale).toEqual([]);
  });
});

describe("English says tag, not label", () => {
  const all = entries();

  it("reads a real catalogue", () => {
    expect(all.length).toBeGreaterThan(1000);
  });

  it("no value calls a tag a label", () => {
    const offenders = all
      .filter(([key, value]) => LABEL_WORD.test(readable(value)) && !(key in OTHER_MEANINGS))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });

  it("every named exception still says label", () => {
    const byKey = new Map(all);
    const stale = Object.keys(OTHER_MEANINGS).filter((key) => {
      const value = byKey.get(key);
      return value === undefined || !LABEL_WORD.test(readable(value));
    });
    expect(stale).toEqual([]);
  });
});

const JOB_WORD = /\bjobs?\b/i;

/** `section.key` to why "job" is the right word there: the work itself, not the record. */
const JOB_OTHER_MEANINGS: Record<string, string> = {
  "appShell.aiAddressBody": "the place the work happens",
  "appShell.usageCapReachedHeadline": "an idiom",
  "domain.rejectRegAddressFix": "a job-site address",
  "misc.photosPageTitle": "a page the customer reads",
  "misc.photosNone": "a page the customer reads",
  "misc.photosIntro": "a page the customer reads",
  "misc.photosTruncated": "a page the customer reads",
  "onboarding.textingDefaultSample2": "a sample text to a customer",
  "settings.afterHoursGreetingNote": "a greeting a caller hears",
  "settingsMore.pushContentBody": "out on the job",
  "settingsMore.mfaConfirmBody": "between jobs",
  "settingsMore.tagLockHint": "mid-job",
};

describe("English says task, not job", () => {
  const all = entries();

  it("no value calls a task a job", () => {
    const offenders = all
      .filter(([key, value]) => JOB_WORD.test(readable(value)) && !(key in JOB_OTHER_MEANINGS))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });

  it("every named exception still says job", () => {
    const byKey = new Map(all);
    const stale = Object.keys(JOB_OTHER_MEANINGS).filter((key) => {
      const value = byKey.get(key);
      return value === undefined || !JOB_WORD.test(readable(value));
    });
    expect(stale).toEqual([]);
  });
});

describe("the menus call the inbox Inbox", () => {
  it("no menu row says Messages or Conversations", () => {
    const rows = [...entries(EN), ...entries(FR_CA)].filter(([key]) => key.startsWith("shell.nav"));
    expect(rows.length, "no menu rows were found").toBeGreaterThan(0);
    expect(rows.filter(([, value]) => value === "Messages" || value === "Conversations")).toEqual([]);
  });
});

// #755: the record of every change is the audit log. "History" was its nav name
// and "Activity log" its search name; Activity is the timeline on a record (#714).
const AUDIT_LOG_OLD_NAMES = /^\s*history\s*$|\bactivity log\b/i;

describe("English calls the audit log the audit log", () => {
  it("no value names it History or Activity log", () => {
    const offenders = entries()
      .filter(([, value]) => AUDIT_LOG_OLD_NAMES.test(readable(value)))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });
});

// French names it "Journal d'audit"; "Historique" alone was the nav name.
const AUDIT_LOG_OLD_NAMES_FR = /^\s*historique\s*$|\bjournal d['’]activité\b/i;

describe("French calls the audit log the journal d'audit", () => {
  it("no value names it Historique or Journal d'activité", () => {
    const all = entries(FR_CA);
    expect(all.length, "the French catalogue is empty").toBeGreaterThan(0);
    const offenders = all
      .filter(([, value]) => AUDIT_LOG_OLD_NAMES_FR.test(readable(value)))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });
});

// A settings heading names its sections, and the one that read "Help and
// history" held the audit log, so no heading or nav label says history.
const HISTORY_WORD = /\bhistor(?:y|ique)\b/i;

describe("no settings heading calls the audit log history", () => {
  it("in English or French", () => {
    const headings = [...entries(EN), ...entries(FR_CA)].filter(([key]) =>
      key.startsWith("settingsMore.nav"),
    );
    expect(headings.length, "no settings headings were found").toBeGreaterThan(0);
    const offenders = headings
      .filter(([, value]) => HISTORY_WORD.test(readable(value)))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });
});

// {ago} and {when} are filled with a timestamp label ("5m", "Yesterday",
// "Jul 14"), so a sentence that adds "ago" reads "Joined Jul 14 ago".
const TIMESTAMP_SLOT = /\{(?:ago|when)\}/;
const SAYS_AGO = /\bago\b|\bil y a\b/i;

describe("a timestamp label is not a duration", () => {
  it("no value with {ago} or {when} also says ago", () => {
    const slots = [...entries(EN), ...entries(FR_CA)].filter(([, value]) => TIMESTAMP_SLOT.test(value));
    expect(slots.length, "no value carries a timestamp slot").toBeGreaterThan(0);
    const offenders = slots
      .filter(([, value]) => SAYS_AGO.test(readable(value)))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });
});
