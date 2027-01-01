import { formatNanpNumber } from "@loonext/shared";
import { html } from "hono/html";

import { auditSentence } from "../audit/sentence";
import { alert, backTo, choice, field, form, page, row, rows, sign } from "./layout";
import type { Html } from "./layout";
import { forField, stamp } from "./time";
import type { Change, FoundWorkspace, Step, WaitingRequest, Workspace } from "./types";

const STATES: Record<string, string> = {
  locked: "Locked", closed: "Closed", erased: "Erased for good", active: "Active", trialing: "Trying it out",
  past_due: "Payment is late", canceled: "Subscription ended", incomplete: "Never paid", paused: "Paused",
};
const inWords = (state: string) => STATES[state] ?? state.replaceAll("_", " ");
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).replaceAll("_", " ");
export const nameOf = (person: { name: string | null; email?: string }) => person.name ?? person.email ?? "Somebody";
/** "Toronto" for America/Toronto: whose clock the times on a page are. */
export const cityOf = (timeZone: string) => (timeZone.split("/").at(-1) ?? timeZone).replaceAll("_", " ");

export const messagePage = (title: string, text: string, isSignedIn = false): Html =>
  page({ title, isSignedIn, body: html`<h1>${title}</h1><p>${text}</p>` });

export const signInPage = (email: string, next: string): Html => page({
  title: "Sign in",
  isSignedIn: false,
  hasScript: true,
  body: html`<h1>Sign in</h1><p class="quiet">${email}</p><p role="alert" class="bad"></p>
<button class="main" data-passkey="sign-in" data-next="${next}">Use your passkey</button>`,
});

export const passkeyPage = (email: string): Html => page({
  title: "Add a passkey",
  isSignedIn: false,
  hasScript: true,
  body: html`<h1>Add a passkey</h1><p class="quiet">${email}</p><p role="alert" class="bad"></p>
<button class="main" data-passkey="add">Add a passkey</button>`,
});

const search = (text: string): Html => html`<form method="post" action="/find">${
  field({ name: "text", label: "Name, email address or number of a workspace", type: "search", value: text })
}<button class="main">Find</button></form>`;

/** What comes next, by whose turn it is. Red is what went wrong. */
const STEPS: Record<Step, ["bad" | "yours" | "waits" | "over", string]> = {
  said_no: ["bad", "Somebody said no"], stopped: ["bad", "The restore stopped"],
  prove: ["yours", "Get a proof"], lock: ["yours", "Lock it"], look: ["yours", "Open a copy"],
  check: ["yours", "Check what comes back"], ask: ["yours", "Ask somebody no email reaches"], hand_over: ["yours", "Hand it over"],
  waits_proof: ["waits", "They haven’t pressed the link yet"], waits_time: ["waits", "People can still say no"],
  waits: ["waits", "Can’t be handed over yet"], working: ["waits", "The records are being read or written"],
  given_back: ["over", "Handed over"], dropped: ["over", "Request closed"],
};
const TURNS = { bad: "Your turn", yours: "Your turn", waits: "Waiting", over: "Earlier requests" };
const turnOf = (step: Step) => TURNS[STEPS[step][0]];
export const overSign = (step: "given_back" | "dropped"): Html => sign(step === "given_back" ? "done" : "over", STEPS[step][1]);
const lockSign = (isLocked: boolean): Html => (isLocked ? sign("locked", "Locked") : sign("open", "Not locked"));
const stepLine = (step: Step): Html => {
  const [kind, words] = STEPS[step];
  if (kind === "bad") return html`<strong class="bad">${words}</strong>`;
  return kind === "yours" ? html`<strong>${words}</strong>` : html`${words}`;
};

export function homePage(requests: WaitingRequest[], refusal: string | null = null): Html {
  const list = (title: string) => {
    const some = requests.filter(({ step }) => turnOf(step) === title);
    return some.length > 0 && html`<h2>${title}</h2>${rows(some.map(({ name, step, locked, request_id: id }) =>
      step === "given_back" || step === "dropped"
        ? row(html`${name}<br>${overSign(step)}`, null, `/request/${id}`)
        : row(html`${name}<br>${lockSign(locked)}`, stepLine(step), `/request/${id}`)))}`;
  };
  return page({
    title: "Workspaces",
    body: html`${alert(refusal)}${search("")}
${[...new Set(Object.values(TURNS))].map((title) => list(title))}`,
  });
}

export const foundPage = (text: string, found: FoundWorkspace[]): Html => page({
  title: "Workspaces",
  body: html`${search(text)}${
    found.length === 0
      ? html`<p>No workspace has that name, address or number.</p>`
      : html`<h2>Found</h2>${rows(found.map((one) =>
        one.request_id !== null && one.step !== null
          ? row(html`${one.name}<br>${lockSign(one.state === "locked")}`, html`${turnOf(one.step)}: ${stepLine(one.step)}`, `/request/${one.request_id}`)
          : row(one.name, `${one.owner_email}. ${inWords(one.state)}`, `/company/${one.company_id}`)))}`
  }`,
});

/** The first time in eight hours. */
export const openPage = (id: string, name: string | null, refusal: string | null = null): Html => page({
  title: "Open a workspace",
  body: html`${backTo("/", "Start")}<h1>Open ${name ?? "this workspace"}?</h1>${alert(refusal)}<p>Its owner sees in the activity log that support looked at it.</p>${
    form({ action: `/company/${id}`, button: "Open", why: "Why do you need to see it?", isMain: true })}`,
});

export function companyPage(w: Workspace, refusal: string | null = null): Html {
  const time = (instant: string) => stamp(instant, w.timezone);
  const member = (one: Workspace["team"][number]) =>
    row(`${nameOf(one)}, ${capital(one.role)}${one.user_id === w.backup_owner ? ", backup owner" : ""}`, html`${
      one.email_changed_at !== null && html`<strong>New address since ${time(one.email_changed_at)}.</strong> `}${
      [one.email, one.second_step && "Has a second step"].filter(Boolean).join(". ")}`);
  const isOver = ({ step }: { step: Step }) => turnOf(step) === TURNS.over;
  const open = w.requests.find((one) => !isOver(one));
  const facts: [string, string][] = [
    ["Plan", w.plan === null ? inWords(w.subscription) : `${capital(w.plan)}. ${inWords(w.subscription)}`],
    ["Numbers", w.numbers.map(({ number, status }) =>
      `${formatNanpNumber(number)}${status === "active" ? "" : ` (${status.replaceAll("_", " ")})`}`).join(", ") || "None"],
    ["Made", time(w.created_at)],
  ];
  if (w.closed_at !== null) facts.push(["Closed", `${time(w.closed_at)}${w.erased_on === null ? "" : `. Erased on ${time(w.erased_on)}`}`]);
  return page({
    title: w.name,
    body: html`${backTo("/", "Start")}<h1>${w.name}</h1>${alert(refusal)}
${w.locked_at === null ? open !== undefined && sign("open", "Not locked") : sign("locked", `Locked since ${time(w.locked_at)}`)}
${open === undefined
    ? html`<p><a class="main" href="/company/${w.id}/ask">Lock it or restore it</a></p>`
    : rows([row(`The request of ${time(open.created_at)}`, html`${turnOf(open.step)}: ${stepLine(open.step)}`, `/request/${open.id}`)])}
<h2>Team</h2>
${rows(w.team.filter(({ active }) => active).map((one) => member(one)))}
${w.team.some(({ active }) => !active) && html`<h2>Switched off</h2>${rows(w.team.filter(({ active }) => !active).map((one) => member(one)))}`}
<h2>The workspace</h2>
${rows([
  ...facts.map(([what, line]) => row(what, line)),
  row("What changed lately", null, `/company/${w.id}/changes`),
  ...w.requests.filter((one) => isOver(one)).map(({ id, step, created_at }) =>
    row(html`The request of ${time(created_at)}<br>${overSign(step === "given_back" ? step : "dropped")}`, null, `/request/${id}`)),
])}`,
  });
}

export function changesPage(w: Workspace, changes: Change[]): Html {
  const names = new Map(w.team.map((one) => [one.user_id, nameOf(one)]));
  const last = changes.at(-1);
  return page({
    title: `What changed in ${w.name}`,
    body: html`${backTo(`/company/${w.id}`, w.name)}<h1>What changed in ${w.name}</h1><p class="quiet">Times in ${cityOf(w.timezone)}</p>
${changes.length === 0 ? html`<p>Nothing.</p>` : rows(changes.map((change) => {
  const sentence = auditSentence({
    actor_user_id: change.user_id, actor_name: names.get(change.user_id ?? "") ?? null, action: change.action,
    target_type: change.action.split(".")[0], before: change.before, after: change.after,
  }, { locale: "en", timeZone: w.timezone });
  return row(sentence, `${stamp(change.at, w.timezone)}${change.place === null ? "" : `, from ${change.place}`}`);
}))}
${changes.length === 100 && last !== undefined && html`<p><a href="/company/${w.id}/changes?before=${encodeURIComponent(last.at)}">Earlier</a></p>`}`,
  });
}

export function askPage(w: Workspace, given: Record<string, string>, refusal: string | null = null): Html {
  const chosen = given.person ?? w.owner;
  return page({
    title: `Who lost ${w.name}?`,
    body: html`${backTo(`/company/${w.id}`, w.name)}<h1>Who lost ${w.name}?</h1>${alert(refusal)}<p>Whoever ran it before gets an email now, and everybody else when it is locked. Each of them can say no.</p>${form({
      action: `/company/${w.id}/ask`,
      button: "Start and send the emails",
      isMain: true,
      why: "What did they tell you?",
      fields: html`<fieldset><legend>Whose account was it?</legend>${w.team.map((one) =>
        choice("radio", "person", one.user_id, `${nameOf(one)}, ${one.email}`, one.user_id === chosen))}</fieldset>
${field({ name: "from", label: "Which address did they write from?", type: "email", value: given.from })}
${field({
  name: "since", label: `When did they last have it? (${cityOf(w.timezone)} time)`, type: "datetime-local", value: given.since,
  latest: forField(new Date().toISOString(), w.timezone),
})}
${field({ name: "new_email", label: "New address to sign in with, if they can’t use the old one any more", type: "email", value: given.new_email, isRequired: false })}`,
    })}`,
  });
}
