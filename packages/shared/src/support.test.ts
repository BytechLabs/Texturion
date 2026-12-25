import { describe, expect, it } from "vitest";

import { EN as WEB_EN, FR_CA as WEB_FR } from "../../../apps/web/src/i18n/catalog";

import { SUPPORT_FIX_PROMISE_KEY, SUPPORT_RESPONSE_TIME_KEY, SUPPORT_TOPICS } from "./support";

function lookUp(table: unknown, key: string, lang: string): string {
  const [section, name] = key.split(".");
  const value = (table as Record<string, Record<string, string>>)[section]?.[name];
  if (typeof value !== "string") throw new TypeError(`no ${lang} for ${key}`);
  return value;
}

const say = (key: string): string => lookUp(WEB_EN, key, "English");
const sayFr = (key: string): string => lookUp(WEB_FR, key, "French");

describe("#253 the response time is stated, not implied", () => {
  it("is one sentence every surface renders", () => {
    // A number typed into three clients separately is a number that drifts,
    // and the drifted one is a promise somebody made without knowing it.
    expect(say(SUPPORT_RESPONSE_TIME_KEY)).toContain("two business days");
  });

  it("promises what a bad week can still keep", () => {
    // "A support channel a solo founder cannot service is worse than none."
    // Never an hours-scale commitment, which one flight breaks.
    expect(say(SUPPORT_RESPONSE_TIME_KEY)).not.toMatch(/hour|minute|immediately|instantly/i);
  });
});

describe("#253 the answers people go looking for", () => {
  it("covers the confusions the issue names", () => {
    const all = SUPPORT_TOPICS.map((t) => `${say(t.questionKey)} ${say(t.answerKey)}`)
      .join(" ")
      .toLowerCase();
    for (const subject of ["registration", "spending cap", "stop", "transfer"]) {
      expect(all, `no answer mentions ${subject}`).toContain(subject);
    }
  });

  it("says all five in French, which is the half nobody re-reads", () => {
    // A key present in English and missing in French falls back to English by
    // design, so this never surfaces as a broken help page — it surfaces as a
    // French reader deciding the app is only half translated.
    for (const topic of SUPPORT_TOPICS) {
      for (const key of [topic.questionKey, topic.answerKey]) {
        expect(sayFr(key), key).not.toBe(say(key));
      }
    }
  });

  it("answers in sentences, not in stubs", () => {
    // A help index whose answers are shorter than the question is a search
    // result, and the reader already had the question.
    for (const topic of SUPPORT_TOPICS) {
      // Both languages: a question that lost its mark in translation reads as
      // a heading, and the answer under it as unrelated prose.
      for (const words of [say, sayFr]) {
        const question = words(topic.questionKey);
        const answer = words(topic.answerKey);
        expect(question.endsWith("?"), question).toBe(true);
        expect(answer.length, question).toBeGreaterThan(question.length);
      }
    }
  });

  it("never promises an approval time we do not control as a certainty", () => {
    // The carriers own that queue. "Usually" is the honest word and it has to
    // survive an edit — a stated certainty here becomes a broken promise on
    // day eight, which is exactly when the customer is already unhappy.
    const registration = SUPPORT_TOPICS.find((t) =>
      say(t.questionKey).includes("registration pending"),
    );
    expect(registration).toBeDefined();
    expect(say(registration!.answerKey)).not.toMatch(
      /guarantee|always takes|will take exactly/i,
    );
  });
});

describe("#321 telling the reporter when it ships", () => {
  it("states the loop rather than implying it", () => {
    // The reason to bother writing in is knowing you will hear back. A promise
    // nobody is told about changes nobody's behaviour.
    expect(say(SUPPORT_FIX_PROMISE_KEY)).toMatch(/fixed/i);
  });
});
