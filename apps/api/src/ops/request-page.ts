import { html } from "hono/html";

import { alert, backTo, choice, field, folded, page, form as plainForm, row, rows, sign } from "./layout";
import type { Html } from "./layout";
import { cityOf, nameOf, overSign } from "./pages";
import { forField, stamp } from "./time";
import type { Counts, Proof, Request, Run } from "./types";

const PROOFS: Record<Proof, string> = {
  email: "They pressed the link at their old address",
  second_step: "They gave the code of the authenticator app they had then",
  colleague: "Somebody who ran it with them said it’s them",
  card: "They knew the card that pays",
  number: "They read a code back from the business number",
};

const DID: Record<string, string> = {
  asked: "Started this request", corrected: "Changed what we know", link_sent: "Sent a link",
  locked: "Locked the workspace", unlocked: "Closed the request and unlocked the workspace", dropped: "Closed the request",
  objection_cleared: "Set an objection aside", preview: "Looked at an older copy", erasures_asked: "Asked whom the owner erased",
  old_values: "Chose which values to use", restored: "Restored the records", taken_back: "Took the records back out",
  given_back: "Handed the workspace over", objected: "Somebody objected", code_tried: "Somebody tried a code",
  files_back: "The files came back", not_reached: "An email couldn’t arrive",
  no_taken_back: "Took their no to the last request back", said_no: "Wrote down a no by phone", said_yes: "Signed in and says yes after all",
  asked_them: "Asked somebody no email reaches",
};

/** The records a person thinks of first. Every other table is folded away. */
const FIRST: Record<string, string> = {
  contacts: "Customers", conversations: "Conversations", messages: "Texts and notes", message_attachments: "Photos and files in texts",
  calls: "Calls and voicemails", tasks: "Tasks", attachments: "Files on notes and tasks", quotes: "Quotes",
  payment_requests: "Payment requests", phone_numbers: "Numbers", company_members: "Team", companies: "The workspace’s own settings",
};

/** The next thing to do, and right below it what else helps with that. */
interface Part {
  now: Html;
  others?: (Html | false)[];
  isWorking?: boolean;
}

/** A step that didn't go through, shown where it was pressed. */
export interface Refused {
  /** As in the address, and with the kind of a link: "lock", "link/email". */
  step: string;
  problem: string;
  /** The list and the reason somebody typed. */
  typed: string;
  why: string;
}

/** What the database answers when that is all that is left (support.why_not_give_back). */
const ASK_FIRST = "Ask whoever no email reaches first";
const ANSWERS: Record<string, string> = { fine: "They have nothing against it", not_reached: "I couldn’t reach them", no: "They say no" };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const numbered = (value: unknown) => (typeof value === "number" ? value : 0);

/** What happens to the rows of one table (docs/RESTORE.md, "What the numbers say"). */
function inWords(whats: Record<string, unknown>): string {
  const n = (...names: string[]) => names.reduce((sum, name) => sum + numbered(whats[name]), 0);
  const parts: [number, string, string][] = [
    [n("gone", "removed"), "comes back", "come back"],
    [n("changed"), "gets its old value", "get their old values"],
    [n("unsure"), "was changed, and nobody can tell by whom", "were changed, and nobody can tell by whom"],
    [n("erased"), "stays erased", "stay erased"],
    [n("kept"), "stays removed", "stay removed"],
    [n("twin", "filled", "left_out"), "met one that is here", "met some that are here"],
    [n("added"), "joined since and is switched off", "joined since and are switched off"],
    [n("dropped", "switched_off"), "was prepared and is switched off", "were prepared and are switched off"],
    [n("blocked_again"), "wrote START since and is blocked again. Tell the owner", "wrote START since and are blocked again. Tell the owner"],
  ];
  return parts.filter(([count]) => count > 0).map(([count, one, many]) => plural(count, one, many)).join(". ");
}

/** What needs a decision or a word to the owner, and apart from that every kind of record.
 *  `choose` is what can be done about the ones nobody can tell about. */
function numbersOf(run: Run, choose: Html | false = false): Html {
  const { company_members: _team, ...counts }: Counts = run.counts ?? {};
  const all: Html[] = [];
  const first: string[] = [];
  const open: Html[] = [];
  const unsure: string[] = [];
  let isBack = 0;
  for (const name of [...Object.keys(FIRST), ...Object.keys(counts).filter((one) => !(one in FIRST) && one !== "ways_in")]) {
    const whats = counts[name] ?? {};
    const line = inWords(whats);
    if (line === "") continue;
    const title = FIRST[name] ?? (name === "opt_outs" ? "Do-not-text list" : `${run.names?.[name] ?? "Other"} (${name})`);
    all.push(row(title, line));
    const back = numbered(whats.gone) + numbered(whats.removed);
    isBack += back;
    if (back > 0 && name in FIRST) first.push(`${title} ${back.toLocaleString("en-US")}`);
    if (numbered(whats.unsure) > 0) unsure.push(`${title} ${numbered(whats.unsure).toLocaleString("en-US")}`);
    if (numbered(whats.blocked_again) > 0) open.push(row(title, inWords({ blocked_again: whats.blocked_again })));
  }
  if (all.length === 0) return html`<p>Nothing is missing, and nothing was changed.</p>`;
  return rows([
    html`${row(`${plural(isBack, "record comes", "records come")} back`, first.join(", "))}${folded("Every kind of record", rows(all))}`,
    ...open,
    ...teamAfter(run),
    ...(unsure.length > 0 ? [html`${row("Changed, and nobody can tell by whom", unsure.join(", "))}${choose}`] : []),
  ]);
}

function teamAfter({ team }: Run): Html[] {
  if (team.length === 0) return [];
  const named = (people: Run["team"]) => people.map((one) => nameOf(one)).join(", ");
  const off = team.filter(({ active }) => !active);
  const also = team.filter(({ active, owns }) => active && !owns);
  return [row("The team", [
    `${named(team.filter(({ owns }) => owns)) || "Nobody"} owns it`,
    also.length > 0 && `${named(also)} can open it too`,
    off.length > 0 && `${named(off)} can’t open it`,
  ].filter(Boolean).join(". "))];
}

class Steps {
  private readonly q: Request;
  private readonly refused: Refused | undefined;
  /** Whether the page has the step that was refused. */
  isRefusalShown = false;
  private hasNewLink = false;
  private hasNotReached = false;
  private hasAddress = false;

  constructor(q: Request, refused: Refused | undefined) {
    this.q = q;
    this.refused = refused;
  }

  /** By name, because "they" could be whoever said no. */
  private get person(): string {
    return nameOf({ name: this.q.person });
  }

  private at(step: string): string {
    return `/request/${this.q.id}/${step}`;
  }

  private form(step: string, { kind, action = step, ...rest }: Omit<Parameters<typeof plainForm>[0], "action"> & { kind?: string; action?: string }): Html {
    const isRefused = this.refused?.step === (kind === undefined ? step : `${step}/${kind}`);
    if (isRefused) this.isRefusalShown = true;
    return plainForm({
      ...rest,
      action: this.at(action),
      refusal: isRefused ? this.refused?.problem : null,
      typed: isRefused ? this.refused?.why : undefined,
      fields: html`${kind !== undefined && html`<input type="hidden" name="kind" value="${kind}">`}${rest.fields}`,
    });
  }

  /** Open when what it holds was just refused. */
  private folded(title: string, body: () => Html): Html {
    const was = this.isRefusalShown;
    const made = body();
    return folded(title, made, this.isRefusalShown && !was);
  }

  private time(instant: string): string {
    return stamp(instant, this.q.timezone);
  }

  private has(...kinds: Proof[]): boolean {
    return this.q.proofs.some(({ kind }) => kinds.includes(kind));
  }

  next(): Part {
    const { q } = this;
    if (q.state === "dropped") return { now: html`` };
    if (q.state === "given_back") return this.givenBack();
    const objection = q.objections.find(({ cleared_at }) => cleared_at === null);
    if (objection !== undefined) return this.objected(objection);
    if (q.locked_at === null && q.proofs.length > 0) return this.lock();
    // A colleague's phone may ring when somebody calls the business number.
    if (q.proofs.length < 2 || q.proofs.every(({ kind }) => kind === "colleague" || kind === "number")) return this.prove();
    if (q.run === null || q.run.state === "undone" || q.run.state === "dropped") return this.look();
    return this.goOn(q.run);
  }

  private objected({ id, email, is_old, made_at, said, why_not_clear }: Request["objections"][number]): Part {
    const { q } = this;
    if (q.run !== null && q.run.undo_asked_at !== null && q.run.state === "applied") return this.goOn(q.run);
    const isBack = q.run?.state === "applied";
    const who = email === "support" ? "One of us" : email;
    let what = is_old && email !== "support" ? "They ran it before, so ask them first." : "Find out who it is.";
    if (said !== null) what = `They said it on the phone: ${said}`;
    const settle = why_not_clear === null
      ? this.form("objection", { action: `objection/${id}`, button: "Set it aside", why: "How do you know that it came from whoever got in?", isMain: true })
      : html`<p>If it came from whoever got in, somebody else in support settles it here, or one more proof does.</p>${this.ways(false)}`;
    return {
      now: html`<section class="stop"><h2>${who} said no on ${this.time(made_at)}</h2>
<p>Nothing goes on until this is settled. ${what}</p>${settle}
${isBack ? this.takeBack(`${who} is right, take the records back out`) : this.close(`${who} is right, close this request`)}${
  q.locked_at === null && q.proofs.length > 0 && this.folded("Lock the workspace meanwhile", () => this.lockForm(false))}</section>`,
    };
  }

  private lockForm(isMain: boolean): Html {
    return html`<p>Everybody is signed out, and keys and connected apps stop. Customers’ texts and calls keep arriving.</p>${
      this.form("lock", { button: "Lock it", reason: "They gave a proof", isMain })}`;
  }

  private lock(): Part {
    return { now: html`<h2>Lock the workspace</h2>${this.given()}${this.lockForm(true)}` };
  }

  private takeBack(title = "Take the records back out"): Html {
    return this.folded(title, () => this.form("take-back", { button: "Take them out" }));
  }

  private close(title: string): Html {
    const { q } = this;
    return this.folded(title, () => html`<p>${
      q.address_before === null ? "Whoever has the workspace now keeps it." : `${q.address_before} signs in again, with a new password.`}</p>${
      this.form("drop", { button: "Close it" })}`);
  }

  private waitsForLink(): boolean {
    return !this.has("email") && !this.q.old_email_lost && this.q.log.some(({ action, details }) => action === "link_sent" && details.kind === "email");
  }

  /** What is left to prove it with. The first one is open when `isOpen`. */
  private ways(isOpen: boolean): Html {
    const { q } = this;
    const isSent = this.waitsForLink();
    const ways: [string, (isMain: boolean) => Html][] = [];
    const link = (title: string): void => {
      if (q.old_email !== null && !this.has("email")) {
        ways.push([title, (isMain) => this.form("link", { kind: "email", button: "Send the link", reason: "To see whether it’s them", isMain })]);
      }
    };
    if (!q.old_email_lost) link(isSent ? "Send the link again" : `Send a link to ${q.old_email}, the address they had`);
    const ask = (): void => {
      ways.push([`Ask somebody who ran it with ${this.person}`, (isMain) => this.form("link", {
        kind: "colleague",
        button: "Send them a link",
        reason: "To ask whether it’s them",
        isMain,
        fields: html`<fieldset><legend>Who?</legend>${q.could_vouch.map((one, index) => {
          const notes = [one.second_step ? "" : ". No second step, so the wait stays", one.no_email ? ". The last email didn’t arrive" : ""].join("");
          return choice("radio", "person", one.user_id, `${nameOf(one)}, ${one.email}${notes}`, index === 0);
        })}</fieldset>`,
      })]);
    };
    // A way that an email can't go comes last.
    const canAsk = q.could_vouch.length > 0 && !this.has("colleague");
    const isLost = q.could_vouch.every(({ no_email }) => no_email);
    if (canAsk && !isLost) ask();
    if (q.has_paid && !this.has("card")) {
      ways.push([`${this.person} knows the card that pays`, (isMain) => html`<p>Ask for the brand and the last four digits. Look in Stripe that it paid before ${this.time(q.broke_in_at)}. Charge a small amount in Stripe, and let them read it to you from their statement. Then refund it.</p>${
        this.form("proof/card", { button: "Save this proof", why: "What did you check?", isMain })}`]);
    }
    if (q.has_number && !this.has("number")) {
      ways.push([`${this.person} has the business number`, (isMain) => html`<p>Call it and say a code. ${this.person} reads the code back to you by email.</p>${
        this.form("proof/number", { button: "Save this proof", why: "What did you check?", isMain })}`]);
    }
    if (canAsk && isLost) ask();
    if (q.old_email_lost) link(`Try ${q.old_email} again, where the last email didn’t arrive`);
    return html`${ways.map(([title, body], index) =>
      isOpen && index === 0 ? html`<p>${title}</p>${body(true)}` : this.folded(title, () => body(false)))}`;
  }

  /** What came in so far, while that is what it is about. */
  private given(): Html | false {
    const { proofs } = this.q;
    return proofs.length > 0 && rows(proofs.map(({ kind, made_at }) => row(PROOFS[kind], this.time(made_at))));
  }

  private prove(): Part {
    const { q } = this;
    const waits = this.waitsForLink();
    let title = "One more proof, and the records can come back";
    if (q.proofs.length === 0) title = "One proof, and you can lock it";
    if (waits) title = `Waiting for ${q.old_email ?? "them"} to press the link`;
    return {
      now: html`<h2>${title}</h2>${this.given()}${
        waits && html`<p>The proof shows up here${q.locked_at === null ? ", and then you can lock it" : ", and then you can restore it"}.${
          q.person_second_step && " If they also give the code of their authenticator app there, nobody has to wait a day."}</p>`}${this.ways(!waits)}`,
    };
  }

  private preview(isMain: boolean): Html {
    const { q } = this;
    const before = new Date(new Date(q.broke_in_at).getTime() - 60_000).toISOString();
    return this.form("preview", {
      button: "Open the copy",
      reason: "To see what is missing",
      isMain,
      fields: field({
        name: "back_to", label: `Minute to go back to (${cityOf(q.timezone)} time)`, type: "datetime-local",
        value: forField(before, q.timezone), latest: forField(q.broke_in_at, q.timezone),
      }),
    });
  }

  private look(): Part {
    return {
      now: html`<h2>See what a restore brings back</h2><p>${this.q.run?.state === "undone" && "The records were taken back out. "}This opens a copy from before, which takes about half an hour. Nothing changes yet.</p>${this.preview(true)}`,
      others: [this.asItIs()],
    };
  }

  private asItIs(): Html {
    return this.folded("Hand it over without restoring", () => this.giveBack(false));
  }

  private goOn(run: Run): Part {
    const isComparing = run.state === "compared" && run.counts === null;
    if (run.state === "reading" || isComparing) return this.working(run, isComparing ? "Comparing again" : `Reading the copy from ${this.time(run.back_to)}`);
    if (run.state === "compared") return run.approved_at === null ? this.compared(run) : this.working(run, "Restoring the records");
    if (run.undo_asked_at !== null) return this.working(run, "Taking the records back out");
    return this.applied(run);
  }

  private working(run: Run, what: string): Part {
    const again = (isMain: boolean) =>
      html`<form method="post" action="${this.at("start")}"><button ${isMain && html`class="main"`}>Start again</button></form>`;
    return {
      isWorking: run.problem === null,
      now: html`<h2>${run.problem === null ? what : "It stopped"}</h2>${
        run.problem === null
          ? html`<p>${run.working ? "This page shows when it’s done." : "It starts in a moment."}</p>`
          : html`<p class="bad">${run.problem}</p>${again(true)}`}`,
      others: [!run.working && run.problem === null && folded("It doesn’t start", again(false)), run.state === "reading" && run.problem !== null && this.folded("Open the copy of another minute", () => this.preview(false))],
    };
  }

  private compared(run: Run): Part {
    const erased = numbered(run.counts?.contacts?.erased_then);
    const unsure = Object.values(run.counts ?? {}).reduce((sum, whats) => sum + numbered(whats.unsure), 0);
    const others = [
      this.folded("Open the copy of another minute", () => this.preview(false)),
      this.asItIs(),
    ];
    if (erased > 0 && !run.erasures_asked) {
      return {
        now: html`<h2>${plural(erased, "customer was", "customers were")} erased for good since</h2>
<p>Ask the owner which ones they erased themselves. Those stay erased. Leave it empty when they erased nobody.</p>${this.form("erased", {
  button: "Compare again",
  isMain: true,
  why: "How did they tell you?",
  fields: html`<label>Their email addresses or numbers, one on each line<textarea name="who" rows="4">${this.refused?.typed}</textarea></label>`,
})}`,
        others: [folded("What comes back so far", numbersOf(run)), ...others],
      };
    }
    const numbers = numbersOf(run, (unsure > 0 || run.unsure_too) && this.folded(
      run.unsure_too ? "Keep today’s values for these" : "Use the old values for these",
      () => this.form("old-values", {
        button: run.unsure_too ? "Keep today’s values" : "Use the old values",
        fields: html`<input type="hidden" name="use" value="${run.unsure_too ? "no" : "yes"}">`,
      })));
    return {
      now: html`<h2>Restore this from ${this.time(run.back_to)}?</h2>${numbers}<p>Texts for later and reminders come back switched off. Until you hand it over, you can take it all back out for 7 days.</p>${this.form("approve", {
        button: "Restore the records",
        isMain: true,
        fields: html`<input type="hidden" name="counts" value="${JSON.stringify(run.counts)}">`,
      })}`,
      others,
    };
  }

  private applied(run: Run): Part {
    const { q } = this;
    const { files } = q;
    const failed = run.counts?.ways_in?.failed;
    return {
      now: html`<h2>The records are back</h2>${files !== null && html`<p>${
        files.done
          ? `${plural(files.found, "file", "files")} came back too.${numbered(files.lost) === 0 ? "" : ` ${plural(numbered(files.lost), "file", "files")} couldn’t be found in any copy.`}`
          : `${plural(files.found, "file", "files")} so far. The rest follows in the next hours, and you can go on meanwhile.`}</p>`}
${failed !== undefined && failed !== null && html`<p class="bad">These may still work, so end them by hand: ${typeof failed === "string" ? failed : JSON.stringify(failed)}</p>`}
${this.giveBack(true)}`,
      others: [
        folded("See what came back", numbersOf(run)),
        this.address("Change how they sign in"),
        this.takeBack(),
      ],
    };
  }

  /** Once more, to a new address that they haven't shown to be theirs. */
  private newLink(): Html | false {
    const { q } = this;
    if (q.state !== "open" || q.new_email === null || q.new_email_read_at !== null || this.hasNewLink) return false;
    this.hasNewLink = true;
    return this.folded(`Send the link to ${q.new_email} again`, () => this.form("link", { kind: "new", button: "Send the link", reason: "To see whether they read it" }));
  }

  /** Another address to sign in with, where that is what comes next or holds it up. */
  private address(title: string): Html | false {
    if (this.q.state !== "open" || this.hasAddress) return false;
    this.hasAddress = true;
    return this.folded(title, () => this.form("correct", { button: "Save the address", why: "What did they tell you?", fields: this.addressFields() }));
  }

  private addressFields(): Html {
    const { q } = this;
    return html`${
      field({ name: "new_email", label: "New address to sign in with, if they can’t use the old one any more", type: "email", value: q.new_email ?? "", isRequired: false })}
<fieldset>${choice("checkbox", "second_step_lost", "yes", "They can’t use their second step any more", q.second_step_lost)}</fieldset>`;
  }

  /** Before the handover, and otherwise below the step. One of them at a time. */
  notReached(isMain = false): Html | false {
    const [who] = this.q.not_reached;
    if (this.q.state !== "open" || who === undefined || this.hasNotReached) return false;
    this.hasNotReached = true;
    const isOwn = who === this.q.old_email;
    const title = isOwn ? `Call ${this.person}` : `Ask ${who}`;
    const body = (): Html => html`<p>${
      isOwn ? `No email arrives at ${who}, and it may be somebody else who wrote to us. Call a number the workspace had before, not one from their email.` : "No email arrives there, so they can’t say no by themselves."}</p>${this.form("asked", {
      button: "Save the answer",
      why: "What did they say, or how did you try?",
      isMain,
      fields: html`<input type="hidden" name="email" value="${who}"><fieldset>${Object.entries(ANSWERS).map(([value, label]) =>
        choice("radio", "answer", value, label, false))}</fieldset>`,
    })}`;
    return isMain ? html`<section class="ask"><h2>${title} first</h2>${body()}</section>` : this.folded(`${title} before you hand it over`, body);
  }

  private giveBack(isMain: boolean): Html {
    const isOnlyThat = isMain && this.q.why_not_give_back === ASK_FIRST;
    return html`${isMain && this.notReached(true)}${!isOnlyThat && this.handOver(isMain)}`;
  }

  private handOver(isMain: boolean): Html {
    const { q } = this;
    if (q.why_not_give_back !== null) {
      const isTooEarly = q.free_at !== null && new Date(q.free_at) > new Date();
      return isTooEarly
        ? html`<h2>Wait until ${this.time(q.free_at!)}</h2><p>Until then, anybody who ran it before can say no. After it you hand it over here.</p>`
        : html`<h2>It can’t be handed over yet</h2><p>${q.why_not_give_back}.</p>${isMain && this.newLink()}${isMain && q.new_email !== null && this.address("Change how they sign in")}`;
    }
    return html`${isMain && html`<h2>Hand it over to ${this.person}</h2>`}${q.payments_changed && html`<p class="bad">Where payments go was changed since they last had it. Tell them to look.</p>`}<p>They sign in with ${q.return_address} and a new password. Whoever joined after ${this.time(q.broke_in_at)} stays switched off until they say so.${
      q.second_step_lost && " Their second step goes."}${q.is_closed && " It is still closed, and they press Reopen."}</p>${this.form("give-back", { button: "Hand it over", isMain })}`;
  }

  private givenBack(): Part {
    const { q } = this;
    const given = new Date(q.given_back_at ?? 0);
    const blocked = numbered(q.run?.counts?.opt_outs?.blocked_again);
    const lost = numbered(q.files?.lost);
    const until = new Date(given.getTime() + 7 * 86_400_000);
    return {
      now: html`<h2>Tell ${this.person}</h2>${rows([
        "Their reminders and texts for later are off until they turn them on.",
        q.plan_ended && "Their plan ended. They pick one again, and numbers that were given up too.",
        blocked > 0 && `${plural(blocked, "customer", "customers")} wrote STOP before and START since, and can’t be texted until they write START again.`,
        lost > 0 && `${plural(lost, "file", "files")} couldn’t be found in any copy.`,
      ].filter((line) => line !== false))}`,
      others: [until > new Date() && this.folded("That was wrong, lock it again", () => this.form("lock", { button: "Lock it" }))],
    };
  }

  /** The request itself, apart from the step. */
  always(): Html {
    const { q } = this;
    const { run } = q;
    const isOut = run === null || run.state === "undone" || run.state === "dropped";
    const isOpen = q.state === "open" && (isOut || (run.state !== "applied" && !run.working && run.approved_at === null));
    const isObjected = q.objections.some(({ cleared_at }) => cleared_at === null);
    // Whoever is being asked says no in the box itself.
    const others = q.from_before.filter((email) => email !== q.not_reached[0]);
    return html`${[
      this.notReached(),
      this.newLink(),
      isOpen && this.folded("Correct who it was, when, or the address", () => this.form("correct", {
        button: "Save the correction",
        why: "What did they tell you?",
        fields: html`${field({
          name: "since", label: `When they last had it (${cityOf(q.timezone)} time)`, type: "datetime-local", value: forField(q.broke_in_at, q.timezone),
          latest: forField(q.created_at, q.timezone),
        })}<fieldset><legend>Whose sign-ins somebody else had</legend>${q.team.map((one) =>
          choice("checkbox", "taken", one.user_id, `${nameOf(one)}, ${one.email}`, q.taken_over.includes(one.user_id)))}</fieldset>${this.addressFields()}`,
      })),
      q.run?.state === "applied" && q.run.undo_asked_at === null && this.address("Change how they sign in"),
      isOpen && !isObjected && this.close("It wasn’t their account, close this request"),
      q.state === "open" && others.length > 0 && this.folded("Write down a no by phone", () => this.form("asked", {
        button: "Write down their no",
        why: "What did they say?",
        fields: html`<input type="hidden" name="answer" value="no"><fieldset><legend>Who?</legend>${others.map((email) =>
          choice("radio", "email", email, email, false))}</fieldset>`,
      })),
      folded("What was done", rows(this.done())),
    ]}`;
  }

  /** Newest first. What they proved themselves isn't in the log. */
  private done(): Html[] {
    const { q } = this;
    const theirs = q.proofs.filter(({ recorded_by }) => recorded_by === null)
      .map(({ kind, made_at }) => ({ at: made_at, what: PROOFS[kind], line: this.time(made_at) }));
    const ours = q.log.map(({ at, by, action, reason, details }) => ({
      at,
      what: (action === "proof" ? PROOFS[details.kind as Proof] : DID[details.answer === "no" ? "said_no" : action]) ?? action,
      line: [this.time(at), by, details.to, details.answer !== "no" && ANSWERS[String(details.answer)], reason].filter(Boolean).join(", "),
    }));
    return [...theirs, ...ours].toSorted((one, other) => new Date(other.at).getTime() - new Date(one.at).getTime()).map(({ what, line }) => row(what, line));
  }

  sign(): Html {
    const { q } = this;
    if (q.state === "dropped") return overSign("dropped");
    if (q.state === "given_back") return sign("done", `Handed over on ${this.time(q.given_back_at ?? q.created_at)}`);
    return q.locked_at === null ? sign("open", "Not locked") : sign("locked", `Locked since ${this.time(q.locked_at)}`);
  }
}

export function requestPage(q: Request, refused?: Refused): Html {
  const steps = new Steps(q, refused);
  const { now, others = [], isWorking = false } = steps.next();
  const always = steps.always();
  return page({
    title: q.company_name,
    ...(isWorking && { again: `/request/${q.id}?again` }),
    body: html`${backTo("/", "Start")}<h1>${q.company_name}</h1>${steps.sign()}
<p class="quiet">${nameOf({ name: q.person })} last had it on ${stamp(q.broke_in_at, q.timezone)} (${cityOf(q.timezone)} time). ${
  q.asked_from} wrote to us. <a href="/company/${q.company_id}">See the workspace</a></p>${alert(steps.isRefusalShown ? null : refused?.problem ?? null)}
${now}${others}
<div class="apart">${always}</div>`,
  });
}
