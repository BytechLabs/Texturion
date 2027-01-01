import { html } from "hono/html";

/** HTML that is safe already. What `html` is given is escaped, whoever wrote it. */
export type Html = ReturnType<typeof html>;
type Part = Html | string | false | null | undefined | (Html | false | null)[];

interface Page {
  title: string;
  body: Part;
  /** Who is signed in. Without it there is nothing to sign out of. */
  isSignedIn?: boolean;
  /** Where to look again in half a minute, while something is being worked on. */
  again?: string;
  hasScript?: boolean;
}

export const page = ({ title, body, isSignedIn = true, again, hasScript }: Page): Html => html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${again !== undefined && html`<meta http-equiv="refresh" content="30; url=${again}">`}
<title>${title}, Loonext support</title>
<link rel="stylesheet" href="/portal.css">
${hasScript === true && html`<script src="/portal.js" defer></script>`}
</head>
<body>
<header><a href="/">Loonext support</a>${isSignedIn && html`<form method="post" action="/sign-out"><button>Sign out</button></form>`}</header>
<main>${body}</main>
</body>
</html>`;

export const backTo = (href: string, title: string): Html => html`<p class="back"><a href="${href}">${title}</a></p>`;

/** What was refused, above the page somebody was on. */
export const alert = (text: string | null | undefined): Html | false => typeof text === "string" && html`<p role="alert" class="bad">${text}</p>`;

/** What a workspace or a request is in, above everything else. */
/** A filled one means locked, everywhere. */
export const sign = (kind: "locked" | "open" | "done" | "over", words: string): Html => html`<p class="state ${kind}">${words}</p>`;

export const rows = (items: Part[]): Html => html`<ul class="rows">${items.map((item) => html`<li>${item}</li>`)}</ul>`;

export const row = (title: Part, line?: Part, href?: string): Html =>
  href === undefined
    ? html`${title}${line && html`<span>${line}</span>`}`
    : html`<a href="${href}">${title}${line && html`<span>${line}</span>`}</a>`;

interface Form {
  action: string;
  button: string;
  fields?: Part;
  /** What the log gets. Every step has a reason. */
  why?: string;
  /** Where the step says it all, nobody is asked. */
  reason?: string;
  isMain?: boolean;
  /** Why it was refused the last time. */
  refusal?: string | null | undefined;
  /** The reason they gave then. */
  typed?: string | undefined;
}

export const form = ({ action, button, fields, why = "Why? Only we see this", reason, isMain = false, refusal = null, typed = "" }: Form): Html =>
  html`<form method="post" action="${action}">${alert(refusal)}${fields}${
    reason === undefined
      ? html`<label>${why}<input name="why" value="${typed}" required maxlength="500" autocomplete="off"></label>`
      : html`<input type="hidden" name="why" value="${reason}">`}${
    isMain ? html`<button class="main">${button}</button>` : html`<button>${button}</button>`}</form>`;

export const folded = (title: string, body: Part, isOpen = false): Html => html`<details ${isOpen && "open"}><summary>${title}</summary>${body}</details>`;

interface Field {
  name: string;
  label: string;
  type?: "text" | "email" | "datetime-local" | "search";
  value?: string;
  isRequired?: boolean;
  latest?: string;
}

export const field = ({ name, label, type = "text", value = "", isRequired = true, latest }: Field): Html =>
  html`<label>${label}<input type="${type}" name="${name}" value="${value}" ${isRequired && "required"} autocomplete="off"${
    latest !== undefined && html` max="${latest}"`}></label>`;

export const choice = (kind: "radio" | "checkbox", name: string, value: string, label: Part, isChosen: boolean): Html =>
  html`<label><input type="${kind}" name="${name}" value="${value}" ${isChosen && "checked"} ${kind === "radio" && "required"}><span>${label}</span></label>`;
