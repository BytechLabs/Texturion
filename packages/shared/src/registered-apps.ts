import { z } from "zod";

import apps from "../data/registered-apps.json" with { type: "json" };
import reserved from "../data/reserved-app-names.json" with { type: "json" };
import { appMayHold } from "./app-scopes";
import { once } from "./once";
import { isOurOwnHost } from "./webhook-events";

/**
 * D275: the apps we register ourselves, as data.
 *
 * `data/registered-apps.json` is the only place that makes an app more than a
 * company's own: that it works in any company, how it proves who it is, the
 * most it can ever be allowed, and whether it may subscribe webhooks through
 * the API. A row in the database can say none of this. An entry is added by a
 * reviewed change, and nothing in the code names an app.
 *
 * What an entry can never say is in this file.
 */

const exactUrl = (value: string): URL | null => {
  // Printable ASCII only, so two addresses that look alike are the same bytes.
  if (!/^[!-~]+$/.test(value) || value.includes("*")) return null;
  // No fragment and no empty question mark: either lets what we add later land where the app's server never sees it.
  if (value.includes("#") || value.endsWith("?") || /%00/i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // The text must already be in the form a browser would send it, or "exactly
  // the same" would depend on who rewrote it.
  if (url.href !== value) return null;
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.hash !== "") return null;
  if (url.port !== "") return null;
  return url;
};

/** Hosts where anybody can have a name, so a name there says nothing about who answers. */
const SHARED_HOSTS = [
  "amazonaws.com",
  "cloudfront.net",
  "herokuapp.com",
  "workers.dev",
  "pages.dev",
  "r2.dev",
  "trycloudflare.com",
  "vercel.app",
  "netlify.app",
  "github.io",
  "githubusercontent.com",
  "azurewebsites.net",
  "appspot.com",
  "run.app",
  "cloudfunctions.net",
  "web.app",
  "firebaseapp.com",
  "onrender.com",
  "fly.dev",
  "ngrok.io",
  "ngrok.app",
  "ngrok-free.app",
  "googleapis.com",
  "webhook.site",
  "pipedream.net",
] as const;

/**
 * A name on the public internet that is the app maker's own: no address on a
 * person's own computer or network, no bare numbers, no name written in
 * another alphabet under an `xn--` label, no name rented on somebody else's
 * host, and never one of ours. An app is somebody else, so none of its
 * addresses is ever ours.
 */
function publicHost(host: string): boolean {
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(host)) return false;
  if (host.split(".").some((label) => label.startsWith("xn--"))) return false;
  if (isOurOwnHost(host)) return false;
  if (SHARED_HOSTS.some((shared) => host === shared || host.endsWith(`.${shared}`))) return false;
  const last = host.slice(host.lastIndexOf(".") + 1);
  return !["localhost", "local", "internal", "test", "invalid", "example", "lan", "home", "arpa"].includes(last);
}

/** A host webhooks may go to: one named machine of the app's maker, at least three names deep. */
function webhookHost(host: string): boolean {
  return publicHost(host) && host.split(".").length >= 3;
}

const appSchema = once(() =>
  z.strictObject({
    /** Our own name for the entry. It never changes, so history can point at it. */
    id: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    /** Shown to people, with the app's picture. */
    name: z.string().min(1).max(120),
    /** One person's app, or a bot for the company. */
    kind: z.enum(["person", "company"]),
    /**
     * `client_id_document`: a public client whose id is the address of a
     * document its maker hosts. `client_secret`: a client that holds a secret,
     * and is never accepted without it.
     */
    proves_itself_by: z.enum(["client_id_document", "client_secret"]),
    client_id: z.string().min(1).max(300),
    /** Where the browser may be sent back to. Matched as whole text. */
    redirect_uris: z.array(z.string().max(300)).min(1).max(5),
    /** The one place its tokens work. */
    works_at: z.enum(["mcp", "public_api"]),
    /** The most it can ever be allowed, whatever it asks for. */
    largest_scopes: z.array(z.string()).min(1),
    /** May subscribe webhooks through the API, and only to these hosts. */
    subscribes_webhooks: z.boolean(),
    webhook_hosts: z.array(z.string()).max(5),
    /**
     * The names that are the maker's own. Every address of the entry is at one
     * of them or under one, so a reviewer reads one line to know whose app it is.
     */
    maker_hosts: z.array(z.string()).min(1).max(3),
    /**
     * The maker's page where somebody starts connecting it, which is how the
     * Connections page offers it. Null for an app that is not offered there.
     */
    connect_at: z.string().max(300).nullable(),
    /** We looked at it before it went on this list. */
    reviewed: z.boolean(),
  }),
);

export type RegisteredApp = z.infer<ReturnType<typeof appSchema>>;

/** The floor for one entry, apart from the list it stands in. */
function entryProblems(app: RegisteredApp): string[] {
  const problems: string[] = [];
  const say = (what: string) => problems.push(`${app.id} ${what}`);

  if (!app.reviewed) say("is not reviewed, and only a reviewed app is on this list");
  // scripts/ops/app-switch.mjs and ops.yml read this word as every app at once.
  if (app.id === "everything") say("has the id that our off switch reads as every app");
  if (app.name !== app.name.trim() || /[\p{Cc}\p{Cf}]/u.test(app.name)) say("has a name with stray spaces or control characters");
  if (isOurName(app.name)) say("carries our own name");

  if (app.kind === "person") {
    if (app.proves_itself_by !== "client_id_document") say("is an app for one person and must be a public client");
    if (app.works_at !== "mcp") say("is an app for one person and works only at the MCP server");
  } else {
    if (app.proves_itself_by !== "client_secret") say("is a bot for the company and must hold a secret");
    if (app.works_at !== "public_api") say("is a bot for the company and works only at the public API");
  }

  if (new Set(app.maker_hosts).size !== app.maker_hosts.length) say("names a host of its maker twice");
  for (const host of app.maker_hosts) {
    if (!publicHost(host)) say(`names a host of its maker that is not a name on the public internet: ${host.slice(0, 60)}`);
  }
  // At one of the maker's names or under one. A name that only ends like one, or stands beside it, is somebody else's.
  const atItsMakers = (host: string) =>
    app.maker_hosts.some((maker) => publicHost(maker) && (host === maker || host.endsWith(`.${maker}`)));
  const elsewhere = (host: string | undefined) => {
    if (host !== undefined && !atItsMakers(host)) say(`has an address at ${host.slice(0, 60)}, which is not its maker's`);
  };

  if (app.proves_itself_by === "client_id_document") {
    const url = exactUrl(app.client_id);
    elsewhere(url?.hostname);
    if (!url || !publicHost(url.hostname) || url.search !== "" || url.pathname === "/") {
      say("needs a client id that is the exact https address of its document");
    }
  } else if (!/^[a-z][a-z0-9_]{11,63}$/.test(app.client_id)) {
    say("needs a client id of ours, not an address");
  }

  if (new Set(app.redirect_uris).size !== app.redirect_uris.length) say("lists a redirect address twice");
  for (const uri of app.redirect_uris) {
    const url = exactUrl(uri);
    elsewhere(url?.hostname);
    if (!url || !publicHost(url.hostname)) {
      say(`has a redirect address that is not an exact https address on the public internet: ${uri.slice(0, 60)}`);
    }
  }

  if (app.connect_at !== null) {
    // A person presses this with our name over it. No question mark either: it could carry a second address.
    const url = exactUrl(app.connect_at);
    if (!url || !publicHost(url.hostname) || url.search !== "" || !atItsMakers(url.hostname)) {
      say("offers a place to connect that is not an exact https address of its maker");
    }
  }

  if (new Set(app.largest_scopes).size !== app.largest_scopes.length) say("lists a permission twice");
  const holder = { kind: app.kind, subscribesWebhooks: app.subscribes_webhooks };
  for (const scope of app.largest_scopes) {
    if (!appMayHold(holder, scope)) say(`could be allowed ${scope}, which its kind may not hold`);
  }

  if (app.subscribes_webhooks) {
    if (app.kind !== "company") say("subscribes webhooks, which only a bot for the company does");
    if (app.webhook_hosts.length === 0) say("subscribes webhooks but names no host they may go to");
    if (!app.largest_scopes.includes("webhooks:manage")) say("subscribes webhooks without the permission for it");
  } else if (app.webhook_hosts.length > 0) {
    say("names webhook hosts but does not subscribe webhooks");
  }
  if (new Set(app.webhook_hosts).size !== app.webhook_hosts.length) say("lists a webhook host twice");
  for (const host of app.webhook_hosts) {
    elsewhere(host);
    if (!webhookHost(host)) say(`has a webhook host that is not the exact name of one machine of its maker: ${host.slice(0, 60)}`);
  }
  return problems;
}

/**
 * What is wrong with a list of registered apps, as sentences. Empty means the
 * list keeps to the floor. An empty list is sound: it registers nobody.
 */
export function registeredAppProblems(list: unknown): string[] {
  if (!Array.isArray(list)) return ["the list of registered apps is unreadable"];
  const problems: string[] = [];
  const seen = { id: new Set<string>(), client: new Set<string>(), name: new Set<string>() };
  for (const [index, entry] of list.entries()) {
    const parsed = appSchema().safeParse(entry);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "entry"))];
      problems.push(`app ${index + 1} is not an app: ${fields.join(", ")}`);
      continue;
    }
    const app = parsed.data;
    const name = appNameSkeleton(app.name);
    if (seen.id.has(app.id)) problems.push(`${app.id} is listed twice`);
    if (seen.client.has(app.client_id)) problems.push(`${app.id} shares its client id with another app`);
    if (seen.name.has(name)) problems.push(`${app.id} has a name that reads like another app's`);
    seen.id.add(app.id);
    seen.client.add(app.client_id);
    seen.name.add(name);
    problems.push(...entryProblems(app));
  }
  return problems;
}

/** Every app we register. Frozen, entries and their lists too. */
export const REGISTERED_APPS: readonly Readonly<RegisteredApp>[] = Object.freeze(
  (apps as (RegisteredApp | null)[]).map((app) =>
    Object.freeze(
      typeof app === "object" && app !== null
        ? {
            ...app,
            redirect_uris: Object.freeze(app.redirect_uris) as string[],
            largest_scopes: Object.freeze(app.largest_scopes) as string[],
            webhook_hosts: Object.freeze(app.webhook_hosts) as string[],
            maker_hosts: Object.freeze(app.maker_hosts) as string[],
          }
        : app,
    ) as RegisteredApp,
  ),
);

/**
 * The registered app with exactly this client id, or null.
 *
 * Whole text, no trimming, no lower-casing and no patterns. Null too when the
 * list holds the id twice or the entry does not keep to the floor, so a broken
 * list registers nobody.
 */
export function registeredApp(clientId: unknown): RegisteredApp | null {
  return theOneWith("client_id", clientId);
}

/**
 * The registered app with exactly this id of ours, or null. A connection's row
 * keeps the id, so this is how a request finds its app again, and as strict as
 * `registeredApp`. An app we took off the list is nobody's app from then on.
 */
export function registeredAppOfId(id: unknown): RegisteredApp | null {
  return theOneWith("id", id);
}

function theOneWith(field: "client_id" | "id", value: unknown): RegisteredApp | null {
  if (typeof value !== "string" || value === "") return null;
  const found = REGISTERED_APPS.filter((app) => (app as RegisteredApp | null)?.[field] === value);
  if (found.length !== 1) return null;
  const parsed = appSchema().safeParse(found[0]);
  if (!parsed.success || entryProblems(parsed.data).length > 0) return null;
  // The whole list has to be sound for a name or id to be unique in it.
  if (registeredAppProblems(REGISTERED_APPS).length > 0) return null;
  return parsed.data;
}

/** What the Connections page needs of an app it offers. */
export interface OfferedApp {
  id: string;
  name: string;
  /** Where its tokens work, which is also how it is connected: by our address, or from the app. */
  works_at: RegisteredApp["works_at"];
  connect_at: string;
}

/**
 * The apps somebody can start connecting from the Connections page, in the
 * list's order. Nobody when the list has a problem anywhere, as for every
 * other lookup here.
 */
export function registeredAppsOffered(): readonly Readonly<OfferedApp>[] {
  if (registeredAppProblems(REGISTERED_APPS).length > 0) return Object.freeze([]);
  return Object.freeze(
    REGISTERED_APPS.flatMap(({ id, name, works_at, connect_at }) =>
      connect_at === null ? [] : [Object.freeze({ id, name, works_at, connect_at })],
    ),
  );
}

/**
 * Is this exactly one of the hosts that app may subscribe webhooks to? The
 * whole host name, never the end of one.
 */
export function registeredAppWebhookHost(clientId: unknown, host: unknown): boolean {
  if (typeof host !== "string" || host === "") return false;
  const app = registeredApp(clientId);
  return app?.subscribes_webhooks === true && app.webhook_hosts.includes(host);
}

/** Is this exactly one of that app's redirect addresses? Whole text, nothing else. */
export function registeredAppRedirects(clientId: unknown, redirectUri: unknown): boolean {
  if (typeof redirectUri !== "string" || redirectUri === "") return false;
  return registeredApp(clientId)?.redirect_uris.includes(redirectUri) === true;
}

/**
 * Letters and digits that pass for a plain letter, as they are written. Small
 * on purpose: it has to catch the names on the reserved list, and any letter
 * it does not know makes a name with plain letters in it refused outright.
 */
const LOOKALIKES: Readonly<Record<string, string>> = Object.freeze({
  // Capital I, small l and the digit one are one stroke in most typefaces, so they are one letter here.
  i: "l", I: "l",
  ø: "o", đ: "d", ł: "l", ß: "ss", æ: "ae", œ: "oe", ð: "d", þ: "th", ı: "l", ɡ: "g",
  // Cyrillic, small and capital.
  а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", і: "l", ј: "j", ѕ: "s", ԁ: "d", һ: "h", ӏ: "l", ԛ: "q", ԝ: "w",
  А: "a", В: "b", Е: "e", К: "k", М: "m", Н: "h", О: "o", Р: "p", С: "c", Т: "t", Х: "x", У: "y", І: "l", Ј: "j", Ѕ: "s",
  // Greek, small and capital.
  α: "a", ο: "o", ρ: "p", ν: "v", ι: "l", κ: "k", τ: "t", υ: "u", ε: "e", χ: "x",
  Α: "a", Β: "b", Ε: "e", Ζ: "z", Η: "h", Ι: "l", Κ: "k", Μ: "m", Ν: "n", Ο: "o", Ρ: "p", Τ: "t", Υ: "y", Χ: "x",
});

/**
 * Digits and signs that pass for a letter when letters follow them in the
 * same word, as in "Zap1er" and "0penAI". At the end of a word they are a
 * number or a full stop, as in "Studio 54" and "Claude3". A digit or an
 * upright stroke counts at the start of a word too; the other signs there
 * are decoration.
 */
const INSIDE_A_WORD: Readonly<Record<string, string>> = Object.freeze({
  "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "l", "|": "l",
});

/** A letter that does not fold. It stays in its word so the word matches nothing. */
const UNKNOWN = "#";

/**
 * Alphabets a name may be written in from end to end. A letter of any other
 * alphabet that does not fold refuses the name: some alphabets hold whole sets
 * of capitals that read as ours, and nobody can list them all.
 */
const WHOLE_NAME_ALPHABETS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Devanagari}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Thai}]/u;

/** A picture made of several joined ones, as in a person with a tool. The joiner inside it hides nothing. */
const JOINED_PICTURE = /\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)+/gu;

interface ReadName {
  /** The words, each as plain letters. */
  words: string[];
  /** Whether the first word is somebody's, as in "Claude's Plumbing": an apostrophe, an "s", then a new word. */
  possessive: boolean;
  /** Holds something no name should: a character that hides or reorders text, or a mix of alphabets. */
  refused: boolean;
  /** Has at least one letter of any alphabet. */
  lettered: boolean;
}

/** A name read as a person reads it: split into words, one case, no accents, look-alikes folded. */
function readName(written: string): ReadName {
  const name = written.replaceAll(JOINED_PICTURE, " ");
  const refusedOutright = /[\p{Cc}\p{Cf}]/u.test(name);
  type Piece = { kind: "letter"; text: string; capital: boolean; small: boolean } | { kind: "maybe"; text: string; leads: boolean } | { kind: "break"; text: string };
  const pieces: Piece[] = [];
  let plain = 0;
  let unknownLatin = 0;
  let unknownOther = 0;
  let unknownAlphabet = false;
  for (const char of name.normalize("NFKD")) {
    if (/\p{M}/u.test(char)) continue;
    const lower = char.toLowerCase();
    const capital = char !== lower;
    const small = !capital && char !== char.toUpperCase();
    if (Object.hasOwn(LOOKALIKES, char) || Object.hasOwn(LOOKALIKES, lower)) {
      const text = Object.hasOwn(LOOKALIKES, char) ? LOOKALIKES[char] : LOOKALIKES[lower];
      if (/^[a-z]$/i.test(char)) plain += 1;
      pieces.push({ kind: "letter", text, capital, small });
    } else if (/^[a-z]$/.test(lower)) {
      plain += 1;
      pieces.push({ kind: "letter", text: lower, capital, small });
    } else if (Object.hasOwn(INSIDE_A_WORD, char)) {
      pieces.push({ kind: "maybe", text: INSIDE_A_WORD[char], leads: /^[\d|]$/.test(char) });
    } else if (/\p{L}/u.test(char)) {
      if (/\p{Script=Latin}/u.test(char)) unknownLatin += 1;
      else unknownOther += 1;
      if (!WHOLE_NAME_ALPHABETS.test(char)) unknownAlphabet = true;
      pieces.push({ kind: "letter", text: UNKNOWN, capital, small });
    } else {
      pieces.push({ kind: "break", text: char });
    }
  }

  const words: string[] = [];
  let word = "";
  let apostropheAfterFirst = false;
  const end = (breaker: string) => {
    if (word === "") return;
    if (words.length === 0) apostropheAfterFirst = /['\u2019\u02BC]/u.test(breaker);
    words.push(word.replaceAll("rn", "m"));
    word = "";
  };
  for (const [index, piece] of pieces.entries()) {
    const before = pieces[index - 1];
    if (piece.kind === "break") {
      end(piece.text);
    } else if (piece.kind === "maybe") {
      let next = index + 1;
      while (pieces[next]?.kind === "maybe") next += 1;
      const lettersFollow = pieces[next]?.kind === "letter";
      const startsAWord = before === undefined || before.kind === "break";
      if (lettersFollow && (piece.leads || !startsAWord)) word += piece.text;
      else end(" ");
    } else {
      const after = pieces[index + 1];
      // A capital after a small letter starts a word, as in "OpenAI". So does
      // the last of a run of capitals when a small letter follows, as in "GPTBot".
      const afterSmall = before?.kind === "letter" && before.small;
      const lastOfRun = before?.kind === "letter" && before.capital && after?.kind === "letter" && after.small;
      if (piece.capital && (afterSmall || lastOfRun)) end(" ");
      word += piece.text;
    }
  }
  end(" ");

  return {
    words,
    possessive: apostropheAfterFirst && words[1] === "s" && words.length > 2,
    refused: refusedOutright || unknownLatin > 0 || unknownAlphabet || (unknownOther > 0 && plain > 0),
    lettered: plain + unknownLatin + unknownOther > 0 || words.length > 0,
  };
}

/**
 * A name reduced to what a person would read it as: one case, no accents,
 * look-alike letters and digits folded, and nothing but letters left.
 */
export function appNameSkeleton(name: string): string {
  return readName(name).words.join("");
}

/** Our own name is reserved whatever the data file says, wherever it shows, inside a word too. */
const ALWAYS_RESERVED = ["loonext"] as const;

function isOurName(name: string): boolean {
  const { words } = readName(name);
  return ALWAYS_RESERVED.some((ours) => holdsAsWords(words, ours, true));
}

/** Do the first words, one or a few in a row, spell exactly this? */
function beginsWith(words: readonly string[], skeleton: string): boolean {
  let joined = "";
  for (const word of words) {
    joined += word;
    if (joined === skeleton) return true;
    if (joined.length >= skeleton.length) return false;
  }
  return false;
}

/** Do some words in a row spell this, or does one word begin with it (or, when asked, hold it)? */
function holdsAsWords(words: readonly string[], skeleton: string, insideAWord = false): boolean {
  for (let start = 0; start < words.length; start += 1) {
    if (insideAWord ? words[start].includes(skeleton) : words[start].startsWith(skeleton)) return true;
    let joined = "";
    for (let stop = start; stop < words.length && joined.length < skeleton.length; stop += 1) {
      joined += words[stop];
      if (joined === skeleton) return true;
    }
  }
  return false;
}

const reservedSchema = once(() =>
  z.strictObject({
    name: z.string().min(1).max(120),
    /**
     * `whole`: taken only as the whole name. `first_word`: also as the first
     * word, for a name people have too, so "Lou, for Dana" is taken and "Lou's
     * helper" is not. `word_start`: taken wherever its words show and at the
     * start of any word, for a name that sits inside everyday words.
     * `anywhere`: taken inside a word too.
     */
    match: z.enum(["whole", "first_word", "word_start", "anywhere"]),
  }),
);

export type ReservedAppName = z.infer<ReturnType<typeof reservedSchema>>;

/** Names a company's own app may not carry, as the data file has them. */
export const RESERVED_APP_NAMES: readonly Readonly<ReservedAppName>[] = Object.freeze(
  (reserved as ReservedAppName[]).map((entry) => Object.freeze(entry)),
);

/** What is wrong with the list of reserved names. */
export function reservedAppNameProblems(list: unknown): string[] {
  if (!Array.isArray(list) || list.length === 0) return ["the list of reserved names is empty or unreadable"];
  const problems: string[] = [];
  for (const [index, entry] of list.entries()) {
    const parsed = reservedSchema().safeParse(entry);
    if (!parsed.success) {
      problems.push(`reserved name ${index + 1} is not a reserved name`);
      continue;
    }
    const read = readName(parsed.data.name);
    const letters = read.words.join("");
    if (read.refused || letters.includes(UNKNOWN) || letters.length < (parsed.data.match === "anywhere" || parsed.data.match === "word_start" ? 5 : 3)) {
      problems.push(`${parsed.data.name} is too short to reserve that way, or is not in plain letters`);
    }
  }
  return problems;
}

/**
 * Would this name pass for ours or for an app we register?
 *
 * The name is read as a person reads it. It is taken when it is a reserved
 * name, when it holds one the way that name's row says, or when it begins
 * with one that is reserved as a first word. Every registered app's name is taken
 * as the whole name. An entry of the list that cannot be read counts as
 * reserved anywhere.
 *
 * Refused as well: a name with a character that hides or reorders text, a
 * name that mixes plain letters with letters of another alphabet that do not
 * fold, and a name with no letter in it. A name wholly in one of the alphabets
 * named above is free. Unsure means taken.
 *
 * This is a check on what an owner types, so a mistake is caught early. It is
 * not what tells a company's own app from one of ours on a screen: that is
 * the picture and the group it is listed in.
 */
export function isReservedAppName(name: unknown): boolean {
  if (typeof name !== "string") return true;
  const read = readName(name);
  if (read.refused || !read.lettered) return true;
  if (isOurName(name)) return true;
  const skeleton = read.words.join("");

  const taken: { skeleton: string; match: ReservedAppName["match"] }[] = [];
  for (const entry of RESERVED_APP_NAMES) {
    const parsed = reservedSchema().safeParse(entry);
    if (parsed.success) {
      taken.push({ skeleton: appNameSkeleton(parsed.data.name), match: parsed.data.match });
    } else {
      const text = (entry as { name?: unknown } | null)?.name;
      if (typeof text === "string") taken.push({ skeleton: appNameSkeleton(text), match: "anywhere" });
    }
  }
  for (const app of REGISTERED_APPS) {
    const text = (app as RegisteredApp | null)?.name;
    if (typeof text === "string") taken.push({ skeleton: appNameSkeleton(text), match: "whole" });
  }

  for (const entry of taken) {
    if (entry.skeleton === "") continue;
    if (skeleton === entry.skeleton) return true;
    if (entry.match === "first_word" && beginsWith(read.words, entry.skeleton) && !(read.words[0] === entry.skeleton && read.possessive)) return true;
    if (entry.match === "word_start" && holdsAsWords(read.words, entry.skeleton)) return true;
    if (entry.match === "anywhere" && holdsAsWords(read.words, entry.skeleton, true)) return true;
  }
  return false;
}
