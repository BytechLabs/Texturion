/**
 * What an app asks, as the lines of the Allow page: every permission there is
 * has words here, and a permission without words takes the whole list away.
 */
import { APP_SCOPE_KINDS } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import rows from "../../../../../packages/shared/data/app-scopes.json";
import { SCOPE_SAYS, scopeLines, SENTENCES } from "./scope-lines";

const en = makeTranslate("en");
const fr = makeTranslate("fr-CA");
const said = (scopes: string[], t = en) => scopeLines(scopes, t)?.map(({ sign, text }) => `${sign}: ${text}`);

describe("the lines for what an app asks", () => {
  it("has words for every permission there is, and for nothing else", () => {
    expect(Object.keys(SCOPE_SAYS).toSorted()).toEqual(Object.keys(APP_SCOPE_KINDS).toSorted());
    expect(rows.map((row) => row.scope).toSorted()).toEqual(Object.keys(SCOPE_SAYS).toSorted());
  });

  it("puts a read under see, a send under send, and never the other way round", () => {
    const signOf = { read: "see", write: "change", send: "send", draft: "draft", manage: "told" } as const;
    for (const [scope, kind] of Object.entries(APP_SCOPE_KINDS)) {
      expect(scopeLines([scope], en)?.map(({ sign }) => sign), scope).toEqual([signOf[kind]]);
    }
  });

  it("says each permission in a sentence of its own kind", () => {
    const alone = Object.fromEntries(Object.keys(SCOPE_SAYS).map((scope) => [scope, scopeLines([scope], en)?.[0]?.text]));
    expect(alone).toEqual({
      "conversations:read": "See texts",
      "messages:read": "See texts",
      "calls:read": "See calls and voicemails",
      "contacts:read": "See customers",
      "tasks:read": "See tasks",
      "planner:read": "See the planner",
      "quotes:read": "See quotes",
      "drafts:write": "Draft texts and changes for you to confirm",
      "contacts:write": "Add and change customers",
      "tasks:write": "Add and change tasks",
      "planner:write": "Add and change the planner",
      "messages:send": "Send texts to customers who texted first",
      "messages:send_new": "Send a first text to customers",
      "webhooks:manage": "Hear about new texts and changes as they happen",
    });
  });

  it("folds an AI app's reading into two lines and its drafts into a third", () => {
    expect(said(["drafts:write", "planner:read", "tasks:read", "contacts:read", "calls:read", "messages:read", "conversations:read"])).toEqual([
      "see: See texts, calls and voicemails",
      "see: See customers, tasks and the planner",
      "draft: Draft texts and changes for you to confirm",
    ]);
  });

  it("names the person an app works for where the reader is somebody else", () => {
    const lines = (t = en) => scopeLines(["drafts:write", "messages:read", "contacts:write"], t, "Sam Carter")?.map(({ text }) => text);
    expect(lines()).toEqual(["See texts", "Draft texts and changes for Sam Carter to confirm", "Add and change customers"]);
    expect(lines(fr)?.[1]).toBe("Préparer des textos et des changements que Sam Carter confirme");
  });

  it("has a wording for another reader for every sentence that says you", () => {
    const speaksToReader = /\b(you|your|yours|vous|votre|vos)\b/i;
    for (const { id, words, wordsOf } of SENTENCES) {
      const saysYou = speaksToReader.test(en(words, { things: "" })) || speaksToReader.test(fr(words, { things: "" }));
      expect(Boolean(wordsOf), id).toBe(saysYou);
      if (!wordsOf) continue;
      for (const t of [en, fr]) {
        const other = t(wordsOf, { person: "Sam Carter", things: "" });
        expect(other, id).toContain("Sam Carter");
        expect(speaksToReader.test(other), id).toBe(false);
      }
    }
  });

  it("takes a second line from the fifth thing seen on", () => {
    expect(said(["calls:read", "messages:read", "contacts:read", "tasks:read"])).toEqual([
      "see: See texts, calls and voicemails",
      "see: See customers and tasks",
    ]);
  });

  it("says a short list of what is seen in one line", () => {
    expect(said(["conversations:read", "contacts:read", "tasks:read", "quotes:read"])).toEqual(["see: See texts, customers, tasks and quotes"]);
    expect(said(["contacts:read"])).toEqual(["see: See customers"]);
    expect(said(["tasks:read", "calls:read"])).toEqual(["see: See calls, voicemails and tasks"]);
  });

  it("says everything a bot can be allowed, in one order whatever order it asked in", () => {
    const every = Object.entries(APP_SCOPE_KINDS).filter(([, kind]) => kind !== "draft").map(([scope]) => scope);
    const lines = [
      "see: See texts, calls and voicemails",
      "see: See customers, tasks, the planner and quotes",
      "change: Add and change customers, tasks and the planner",
      "send: Send texts to customers who texted first",
      "send: Send a first text to customers",
      "told: Hear about new texts and changes as they happen",
    ];
    expect(said(every)).toEqual(lines);
    expect(said(every.toReversed())).toEqual(lines);
  });

  it("names a thing once when two permissions both show it", () => {
    expect(said(["conversations:read", "messages:read", "conversations:read"])).toEqual(["see: See texts"]);
  });

  it("says it in French", () => {
    expect(said(["conversations:read", "calls:read", "contacts:read", "tasks:read", "planner:read", "quotes:read", "contacts:write", "messages:send"], fr)).toEqual([
      "see: Voir les textos, les appels et les messages vocaux",
      "see: Voir les clients, les tâches, le planificateur et les soumissions",
      "change: Ajouter et modifier les clients",
      "send: Envoyer des textos aux clients qui ont écrit en premier",
    ]);
  });

  it.each([
    [[]],
    [["made:up"]],
    [["conversations:read", "billing:read"]],
    [["conversations:read", "toString"]],
    [["conversations:read", "__proto__"]],
    [["conversations:read", ""]],
  ])("has no list at all when a permission has no words: %j", (scopes) => {
    expect(scopeLines(scopes, en)).toBeNull();
  });
});
