import { isMmsMediaType, MMS_MAX_MEDIA_BYTES, MMS_MAX_MEDIA_ITEMS } from "@loonext/shared";
import type { MmsMediaType, WorkPhase } from "@loonext/shared";

import { dropAllNoteUploads } from "@/lib/attachments/note-uploads";

/**
 * Client-side composer drafts, one per conversation (SPEC: the server keeps NO
 * drafts, so cross-open persistence is purely ours). Keyed per conversation
 * because the composer is reused across threads, and a half-typed reply to one
 * customer must never appear in the box for the next.
 *
 * Text only: staged attachments are File handles that cannot outlive the tab,
 * and restoring dead chips would be a lie about what is about to be sent.
 */

const PREFIX = "loonext:composer-draft:";
const SEND_ATTEMPT_PREFIX = "loonext:composer-send-attempt:";
const DRAFT_RESTORED = "loonext:composer-draft-restored";
const SEND_AGAIN = "loonext:composer-send-again";
const STARTED_AT_PREFIX = "loonext:composer-draft-started-at:";
export const MODE_PREFIX = "loonext:composer-draft-mode:";
const MENTION_PREFIX = "loonext:composer-draft-mentions:";
const FAILED_SEND_PREFIX = "loonext:composer-failed-send:";
const STORED_PREFIXES = [
  PREFIX, MODE_PREFIX, STARTED_AT_PREFIX, MENTION_PREFIX, FAILED_SEND_PREFIX, SEND_ATTEMPT_PREFIX,
];

export type ComposerDraftMode = "sms" | "note";

/** The new-conversation screen's draft rides a fixed slot. */
export const NEW_CONVERSATION_DRAFT = "new";

/** Texts this browser refused to store. They last as long as the page. */
const unstored = new Map<string, readonly UnansweredText[]>();

/** The files of notes that aren't saved yet, by the key of the note. */
const noteFiles = new Map<string, readonly File[]>();

/** Whose drafts are open. Null while signed out, when nothing is read or kept. */
let owner: string | null = null;

/**
 * Opens one person's drafts and removes anyone else's left on this browser.
 * Drafts from before they were kept per person name nobody, so they go too.
 */
export function openComposerDraftsFor(userId: string): void {
  if (owner === userId) return;
  owner = userId;
  unstored.clear();
  noteFiles.clear();
  dropAllNoteUploads();
  removeStored((key) => !STORED_PREFIXES.some((prefix) => key.startsWith(`${prefix}${userId}:`)));
}

/** Signing out: remove every draft and unfinished send, and keep no more. */
export function closeComposerDrafts(): void {
  owner = null;
  unstored.clear();
  noteFiles.clear();
  dropAllNoteUploads();
  removeStored(() => true);
}

function removeStored(matches: (key: string) => boolean): void {
  try {
    const store = browserStorage();
    if (!store) return;
    const keys = Array.from({ length: store.length }, (_, index) => store.key(index) ?? "");
    for (const key of keys) {
      if (STORED_PREFIXES.some((prefix) => key.startsWith(prefix)) && matches(key)) {
        store.removeItem(key);
      }
    }
  } catch {
    // Blocked storage holds no drafts either.
  }
}

function draftKey(prefix: string, conversationId: string): string {
  return `${prefix}${owner}:${conversationId}`;
}

function storage(): Storage | null {
  return owner === null ? null : browserStorage();
}

function browserStorage(): Storage | null {
  // Server render, private-mode quota refusals, and disabled storage all end
  // up here. A draft is a convenience; losing it must never break the composer.
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadDraft(conversationId: string): string {
  try {
    return storage()?.getItem(draftKey(PREFIX, conversationId)) ?? "";
  } catch {
    return "";
  }
}

export function loadDraftMode(conversationId: string): ComposerDraftMode {
  try {
    return storage()?.getItem(draftKey(MODE_PREFIX, conversationId)) === "note"
      ? "note"
      : "sms";
  } catch {
    return "sms";
  }
}

export function loadDraftStartedAt(conversationId: string): string | null {
  try {
    return storage()?.getItem(draftKey(STARTED_AT_PREFIX, conversationId)) ?? null;
  } catch {
    return null;
  }
}

export function saveDraft(
  conversationId: string,
  text: string,
  mode?: ComposerDraftMode,
  startedAt?: string | null,
): void {
  try {
    const store = storage();
    if (!store) return;
    if (text.trim() === "") {
      store.removeItem(draftKey(PREFIX, conversationId));
      store.removeItem(draftKey(MODE_PREFIX, conversationId));
      store.removeItem(draftKey(STARTED_AT_PREFIX, conversationId));
    } else {
      if (mode !== undefined) store.setItem(draftKey(MODE_PREFIX, conversationId), mode);
      if (startedAt) store.setItem(draftKey(STARTED_AT_PREFIX, conversationId), startedAt);
      store.setItem(draftKey(PREFIX, conversationId), text);
    }
  } catch {
    // Full or blocked storage: the draft simply is not kept.
  }
}

export function clearDraft(conversationId: string): void {
  saveDraft(conversationId, "");
}

/** What did not go out, on its way back to the box it was written in. */
interface ReturnedDraft {
  conversationId: string;
  text: string;
  mode: ComposerDraftMode;
  mentions: readonly StoredMention[];
  workPhase: WorkPhase | null;
  files: readonly File[];
}

/** False when other words are in the box: they stay, and these need another place. */
export function restoreComposerDraft(
  conversationId: string,
  text: string,
  mode: ComposerDraftMode,
  { mentions = [], workPhase = null, files = [] }: Partial<Pick<ReturnedDraft, "mentions" | "workPhase" | "files">> = {},
): boolean {
  const current = loadDraft(conversationId);
  if (current.trim() !== "" && current !== text) return false;
  // Asked first: the box on screen is ahead of storage, which is written a moment after typing.
  const taken = window.dispatchEvent(new CustomEvent<ReturnedDraft>(DRAFT_RESTORED, {
    detail: { conversationId, text, mode, mentions, workPhase, files },
    cancelable: true,
  }));
  if (!taken) return false;
  saveDraft(conversationId, text, mode);
  saveDraftMentions(conversationId, mentions);
  return true;
}

/** The listener answers whether its box took the words. */
export function onComposerDraftRestored(
  conversationId: string,
  listener: (draft: ReturnedDraft) => boolean,
): () => void {
  const onRestore = (event: Event) => {
    if (event instanceof CustomEvent && event.detail?.conversationId === conversationId &&
        !listener(event.detail)) event.preventDefault();
  };
  window.addEventListener(DRAFT_RESTORED, onRestore);
  return () => window.removeEventListener(DRAFT_RESTORED, onRestore);
}

export function requestSendAgain(conversationId: string, body: string): void {
  window.dispatchEvent(new CustomEvent(SEND_AGAIN, { detail: { conversationId, body } }));
}

export function onSendAgain(conversationId: string, listener: (body: string) => void): () => void {
  const receive = (event: Event) => {
    if (event instanceof CustomEvent && event.detail?.conversationId === conversationId &&
        typeof event.detail.body === "string") listener(event.detail.body);
  };
  window.addEventListener(SEND_AGAIN, receive);
  return () => window.removeEventListener(SEND_AGAIN, receive);
}

/**
 * The teammates named on a note draft, kept beside the text.
 *
 * A mention is two things: the "@Sam" the author typed and the id that decides
 * who gets told. Persisting only the text restored a draft that still SAID
 * "@Sam" while notifying nobody, which is worse than losing the draft: the
 * words on screen were positive evidence of something that would not happen.
 *
 * Stored under its own key so a text-only draft written by an older build is
 * still read correctly, and so a parse failure costs the picks rather than the
 * draft.
 */
export interface StoredMention {
  userId: string;
  name: string;
}

export function loadDraftMentions(conversationId: string): StoredMention[] {
  try {
    const raw = storage()?.getItem(draftKey(MENTION_PREFIX, conversationId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Anything that is not a well-formed pick is dropped: a half-understood
    // mention must never become a notification for the wrong person.
    return parsed.filter(
      (row): row is StoredMention =>
        typeof row === "object" &&
        row !== null &&
        typeof (row as StoredMention).userId === "string" &&
        typeof (row as StoredMention).name === "string",
    );
  } catch {
    return [];
  }
}

export function saveDraftMentions(
  conversationId: string,
  mentions: readonly StoredMention[],
): void {
  try {
    const store = storage();
    if (!store) return;
    if (mentions.length === 0) {
      store.removeItem(draftKey(MENTION_PREFIX, conversationId));
    } else {
      store.setItem(draftKey(MENTION_PREFIX, conversationId), JSON.stringify(mentions));
    }
  } catch {
    // As above: losing the picks is survivable, and the text-presence check
    // means a lost pick fails CLOSED (nobody is notified).
  }
}

export function clearDraftMentions(conversationId: string): void {
  try {
    storage()?.removeItem(draftKey(MENTION_PREFIX, conversationId));
  } catch {
    // As above.
  }
}

/**
 * #299 — the Idempotency-Key of a send that failed, kept with the draft it
 * restored.
 *
 * WHY THIS HAS TO BE PERSISTED, and why it was not before.
 *
 * A failed send restores the draft, so the natural next action is to press send
 * again. `idempotencyKeyFor` makes that safe by reusing the key when the content
 * is unchanged: a send whose response was merely LOST — the exact shape of a
 * network blip — is then collapsed server-side instead of reaching the customer
 * twice and billing twice.
 *
 * That guarantee lived in a React ref, and a ref dies with the page. The draft
 * did not: it is written to storage above, precisely so a reload cannot lose it.
 * So the two halves of one safety property had different lifetimes, and a reload
 * kept the half that invites the retry while dropping the half that makes it
 * safe.
 *
 * A reload is not a hypothetical here. #299's own reasoning is that a mid-session
 * drop makes the product look broken and the reasonable response is to refresh —
 * which is to say the double-send was most likely in exactly the situation the
 * key exists for. The phones never had this gap: their outbox row stores the key
 * alongside the message, so it survives an app kill by construction (#234).
 *
 * Stored per conversation and under its own key, so a parse failure costs the
 * safety marker rather than the words.
 */
/** The last attempt that failed on this thread, as it survives a reload. */
export interface StoredFailedSend {
  /** Everything that makes the message what it is — text plus staged files. */
  signature: string;
  key: string;
}

export function loadFailedSend(conversationId: string): StoredFailedSend | null {
  try {
    const raw = storage()?.getItem(draftKey(FAILED_SEND_PREFIX, conversationId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const row = parsed as StoredFailedSend;
    // A half-written marker must not be trusted: reusing an empty key would
    // send with no key at all, which is worse than minting a fresh one.
    if (typeof row.signature !== "string" || typeof row.key !== "string") {
      return null;
    }
    if (row.key === "") return null;
    return { signature: row.signature, key: row.key };
  } catch {
    return null;
  }
}

export function saveFailedSend(
  conversationId: string,
  attempt: StoredFailedSend,
): void {
  try {
    storage()?.setItem(
      draftKey(FAILED_SEND_PREFIX, conversationId),
      JSON.stringify(attempt),
    );
  } catch {
    // Full or blocked storage. The retry then mints a fresh key, which is the
    // behaviour that shipped before this existed — degraded, not broken.
  }
}

export function clearFailedSend(conversationId: string): void {
  try {
    storage()?.removeItem(draftKey(FAILED_SEND_PREFIX, conversationId));
  } catch {
    // As above.
  }
}

interface StoredSendMedia {
  name: string;
  content_type: MmsMediaType;
  base64: string;
}

/** A text that was sent from here and has no answer yet, or didn't go out. */
export interface UnansweredText {
  key: string;
  body: string;
  media: StoredSendMedia[];
  templateId?: string;
  templateEdited?: boolean;
  /** It did not go out. Without this it is on its way, or the page closed before the answer. */
  failed?: true;
  /** Why the server refused it. */
  reason?: string;
  /** The server will never take it as it stands, so its words have to change first. */
  refused?: true;
  /** It is a note for the crew. No customer may ever get it. */
  note?: UnsavedNote;
}

interface UnsavedNote {
  mentions: readonly StoredMention[];
  workPhase: WorkPhase | null;
  /** How many files go with it. The files themselves last as long as the page. */
  fileCount: number;
}

function sendAttemptKey(userId: string, conversationId: string): string {
  return `${SEND_ATTEMPT_PREFIX}${userId}:${conversationId}`;
}

/** Who shows texts that did not go out, and the conversation that is open there, if one is. */
const attemptWatchers = new Map<() => void, string | undefined>();

/** Calls back when a text leaves, fails or arrives, in this tab or another. */
export function watchUnsentTexts(listener: () => void, openConversationId?: string): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(SEND_ATTEMPT_PREFIX)) listener();
  };
  attemptWatchers.set(listener, openConversationId);
  window.addEventListener("storage", onStorage);
  return () => {
    attemptWatchers.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function isUnansweredText(value: unknown): value is UnansweredText {
  const row = value as UnansweredText | null;
  return typeof row === "object" && row !== null &&
    typeof row.body === "string" && typeof row.key === "string" && row.key !== "" &&
    Array.isArray(row.media) &&
    row.media.length <= MMS_MAX_MEDIA_ITEMS &&
    row.media.every((file) =>
      file && typeof file.name === "string" && typeof file.content_type === "string" &&
      isMmsMediaType(file.content_type) && typeof file.base64 === "string" &&
      file.base64.length <= Math.ceil(MMS_MAX_MEDIA_BYTES / 3) * 4
    );
}

/** Every text this person sent here that isn't known to have gone out, oldest first. */
export function loadUnansweredTexts(userId: string, conversationId: string): readonly UnansweredText[] {
  const key = sendAttemptKey(userId, conversationId);
  const inMemory = unstored.get(key);
  if (inMemory) return inMemory;
  try {
    const raw = storage()?.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    // One on its own is how it was kept before there could be several.
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(isUnansweredText);
  } catch {
    return [];
  }
}

function tellWatchers(): void {
  for (const changed of attemptWatchers.keys()) changed();
}

function writeUnansweredTexts(userId: string, conversationId: string, texts: readonly UnansweredText[]): void {
  if (owner === null) return;
  const key = sendAttemptKey(userId, conversationId);
  unstored.delete(key);
  try {
    const store = browserStorage();
    // First, so that a refused write can't leave the older list behind.
    store?.removeItem(key);
    if (texts.length > 0) {
      if (!store) throw new Error("No storage");
      store.setItem(key, JSON.stringify(texts));
    }
  } catch {
    // Full or blocked: it must still be on screen until it has gone out.
    unstored.set(key, texts);
  }
  tellWatchers();
}

/** The last thing written here that is on its way or did not go. Null when all went. */
export function lastUnsent(conversationId: string, sendingKeys: readonly (string | undefined)[] = []): UnansweredText | null {
  if (owner === null) return null;
  return loadUnansweredTexts(owner, conversationId)
    .findLast((text) => text.failed || sendingKeys.includes(text.key)) ?? null;
}

export function filesOfUnsavedNote(key: string): readonly File[] {
  return noteFiles.get(key) ?? [];
}

/** Out of the box and into the conversation, before it is saved. */
export function addUnsavedNote(
  userId: string,
  conversationId: string,
  { key, body, mentions, workPhase, files }: {
    key: string; body: string; mentions: readonly StoredMention[]; workPhase: WorkPhase | null; files: readonly File[];
  },
): UnansweredText {
  const text: UnansweredText = { key, body, media: [], note: { mentions, workPhase, fileCount: files.length } };
  if (files.length > 0) noteFiles.set(key, files);
  addUnansweredText(userId, conversationId, text);
  return text;
}

/** Out of the box and into the conversation, before it is sent. */
export function addUnansweredText(userId: string, conversationId: string, text: UnansweredText): void {
  writeUnansweredTexts(userId, conversationId, [...loadUnansweredTexts(userId, conversationId), text]);
}

/** It did not go out, and why if the server said. True when the conversation is open, so it is on screen. */
export function markTextFailed(userId: string, conversationId: string, key: string, reason?: string, refused?: true): boolean {
  const texts = loadUnansweredTexts(userId, conversationId);
  if (!texts.some((text) => text.key === key)) return false;
  writeUnansweredTexts(userId, conversationId, texts.map((text) =>
    text.key === key ? { ...text, failed: true, reason, refused } : text));
  return [...attemptWatchers.values()].includes(conversationId);
}

/** It went out, or somebody decided against it. */
export function removeUnansweredText(userId: string, conversationId: string, key: string): void {
  const texts = loadUnansweredTexts(userId, conversationId);
  if (!texts.some((text) => text.key === key)) return;
  writeUnansweredTexts(userId, conversationId, texts.filter((text) => text.key !== key));
}

/** Undo of deleting one: back in the place it had. */
export function putBackUnansweredText(userId: string, conversationId: string, text: UnansweredText, place: number): void {
  writeUnansweredTexts(userId, conversationId, loadUnansweredTexts(userId, conversationId).toSpliced(place, 0, text));
}

/**
 * #299/#269 — save whatever is in the box when the page is going away.
 *
 * The composer writes its draft on a debounce: one entry per idle moment
 * rather than one per keystroke. That is right for the steady state and wrong
 * at exactly the moment it matters, because the debounce's cleanup CANCELS a
 * pending write. Type a reply and leave inside that window — close the tab,
 * reload, background the app, open another thread — and the last keystrokes
 * are discarded rather than saved.
 *
 * #299 makes it specific rather than theoretical. A mid-session network drop
 * makes the product look broken, the reasonable response is a reload, and that
 * reload lands inside the window somebody was still typing in. The draft
 * feature exists precisely so that reply survives, and it was losing it in the
 * one case it was built for. #269 was this same bug on Android.
 *
 * `pagehide` rather than `beforeunload`: the latter disqualifies a page from
 * the bfcache and does not fire reliably on mobile. `visibilitychange` covers
 * the phone that is backgrounded and then killed without the page ever hiding.
 * Unmount is the third exit, and the one a thread switch takes.
 *
 * `read` is called at flush time rather than closed over, so the listener is
 * registered once and never re-registers on a keystroke. Writing the same
 * value twice is free — this is a localStorage set, not a request — so a flush
 * that races the timer costs nothing.
 */
export function flushDraftOnExit(
  read: () => {
    conversationId: string;
    text: string;
    mode?: ComposerDraftMode;
    startedAt?: string | null;
    mentions: readonly StoredMention[];
  },
): () => void {
  if (typeof window === "undefined") return () => {};

  const writer = owner;
  const flush = () => {
    // Somebody else has signed in since these words were typed.
    if (owner !== writer) return;
    const { conversationId, text, mode, startedAt, mentions } = read();
    saveDraft(conversationId, text, mode, startedAt);
    saveDraftMentions(conversationId, mentions);
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flush();
  };

  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    window.removeEventListener("pagehide", flush);
    document.removeEventListener("visibilitychange", onVisibility);
    flush();
  };
}
