"use client";

import { Check, CircleHelp, Loader2, MessageSquareText, TriangleAlert, Undo2, X } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { louGoesTogether, louProposalBlocks, louSameChanges } from "@/lib/api/lou";
import type { LouCard, LouCardValue, LouDecision, LouEnded, LouPressProblem, LouTurn, LouWaiting } from "@/lib/api/lou";
import { cn } from "@/lib/utils";

export interface LouActions {
  confirm: (turnId: string, ids: readonly string[], leftOut?: readonly string[], set?: string) => Promise<LouPressProblem | null>;
  dismiss: (turnId: string, ids: readonly string[]) => Promise<LouPressProblem | null>;
  undo: (turnId: string, ids: readonly string[]) => Promise<LouPressProblem | null>;
}

type Quote = readonly [string, string];

const PROBLEMS: Record<LouPressProblem, MessageKey> = {
  unreachable: "shell.louPressUnreachable",
  busy: "shell.louBusy",
  not_as_shown: "shell.louNotAsShown",
  undo_refused: "shell.louUndoRefused",
  undo_changed: "shell.louUndoChanged",
};

/**
 * How each ending reads. One that is settled folds to a line with a word for its state.
 * One the person may have to look into stays open, with a sentence that says what is known.
 */
const ENDED: Record<LouEnded, { folds: true; state: MessageKey | null } | { folds: false; says: MessageKey }> = {
  // No word: beside a task's name "done" would read as the task being finished. The tick says it.
  done: { folds: true, state: null },
  undone: { folds: true, state: "shell.louUndone" },
  dismissed: { folds: true, state: "shell.louDismissed" },
  // Asked for and never tried is not the person's own doing, so it stays open like one that was refused.
  not_run: { folds: false, says: "shell.louSkipped" },
  refused: { folds: false, says: "shell.louRefused" },
  changed: { folds: false, says: "shell.louChanged" },
  not_allowed: { folds: false, says: "shell.louNotAllowedChange" },
  gone: { folds: false, says: "shell.louGone" },
  failed: { folds: false, says: "shell.louCantTell" },
  back_unknown: { folds: false, says: "shell.louUndoCantTell" },
};

/** Why the app took a request and the thing itself did not happen, for the kinds the screen has words for. */
const REFUSALS: Record<string, MessageKey> = {
  not_done: "shell.louTextNotSent",
  // The app wants a code to make sure it is them, and only the app's own screen can ask for one.
  mfa_reprove_required: "shell.louNeedsProof",
  confirmation_code_required: "shell.louNeedsProof",
};

/** The endings after which the record is as it was before Lou proposed. */
const DID_NOT_HAPPEN: ReadonlySet<LouEnded> = new Set(["undone", "dismissed"]);

/** The words for how many changes a button covers. */
type Counted = (one: MessageKey, several: MessageKey, count: number) => string;

/** Each state has a shape of its own, so none is told from another by colour. */
function EndedIcon({ ended, isSaid = true }: { ended: LouEnded; isSaid?: boolean }) {
  const t = useT();
  const common = { strokeWidth: 1.75, "aria-hidden": true } as const;
  // Where no word follows the tick, the tick carries it for somebody who does not see it.
  if (ended === "done" && !isSaid) return <Check role="img" aria-label={t("shell.louDone")} className="size-4 text-app-olive" strokeWidth={1.75} />;
  if (ended === "done") return <Check className="size-4 text-app-olive" {...common} />;
  if (ended === "undone") return <Undo2 className="size-4 text-app-muted" {...common} />;
  if (ended === "dismissed") return <X className="size-4 text-app-muted" {...common} />;
  if (ended === "failed" || ended === "gone" || ended === "back_unknown") return <CircleHelp className="size-4 text-app-amber-ink" {...common} />;
  return <TriangleAlert className="size-4 text-app-amber-ink" {...common} />;
}

/** A value in the server's words. A name that is somebody's own words cut short is drawn as a quotation. */
const shown = (value: LouCardValue, quote: Quote) => (value.quoted ? `${quote[0]}${value.text}${quote[1]}` : value.text);

/** A record by its name, with which one it is beside it and never as part of it. */
function Value({ value, quote, isPlain = false }: { value: LouCardValue; quote: Quote; isPlain?: boolean }) {
  return (
    <span className="break-words">
      {shown(value, quote)}
      {!isPlain && value.which !== null && (
        <>
          {" "}
          <span className="pl-1 text-[13px] font-normal text-app-muted">{value.which}</span>
        </>
      )}
    </span>
  );
}

/** Everything a proposal would set, in the server's words, with what it was where that is known. */
function Lines({ card, quote, withWas = true, isSettled = false }: { card: LouCard; quote: Quote; withWas?: boolean; isSettled?: boolean }) {
  const t = useT();
  return (
    <>
      {card.lines.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
          {card.lines.map((line, at) => (
            // A card is laid out once and never reordered.
            // eslint-disable-next-line react/no-array-index-key
            <div key={at} className={cn("col-span-2", line.words ? "space-y-0.5" : "grid grid-cols-subgrid")}>
              <dt className="text-app-muted">{line.label}</dt>
              <dd className="min-w-0 text-app-ink">
                {line.words ? (
                  line.now.map((value, entry) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <blockquote key={entry} className="break-words whitespace-pre-wrap">
                      {`${quote[0]}${value.text}${quote[1]}`}
                    </blockquote>
                  ))
                ) : (
                  <ul>
                    {line.now.map((value, entry) => (
                      // eslint-disable-next-line react/no-array-index-key
                      <li key={entry}>
                        <Value value={value} quote={quote} />
                      </li>
                    ))}
                  </ul>
                )}
                {withWas && !isSettled && line.was !== null && line.was.length > 0 && (
                  <ul className="text-[13px] text-app-muted">
                    {line.was.map((value, entry) => (
                      // eslint-disable-next-line react/no-array-index-key
                      <li key={entry}>
                        {entry === 0 && <span>{t("shell.louWas")} </span>}
                        <Value value={value} quote={quote} />
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!isSettled &&
        card.hears.map((sentence) => (
          <p key={sentence} className="flex gap-2 text-app-ink">
            <MessageSquareText className="mt-0.5 size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
            {sentence}
          </p>
        ))}
      {!isSettled &&
        [...card.notes, ...(card.written === null ? [] : [card.written])].map((sentence) => (
          <p key={sentence} className="text-[13px] text-app-muted">
            {sentence}
          </p>
        ))}
    </>
  );
}

/** What an ended proposal says of itself: the word of its state, or the sentence of one that stays open. */
function saysOf(card: LouCard, decision: LouDecision, isUndoAbout: boolean): MessageKey | null {
  const ended = ENDED[decision.ended];
  if (!ended.folds) return (decision.ended === "refused" && decision.code !== null ? REFUSALS[decision.code] : undefined) ?? ended.says;
  // Only a change inside the crew is ever put back, so only one of those says when it is not.
  const stays = decision.ended === "done" && isUndoAbout && !decision.undo && card.press === "crew_change";
  return stays ? "shell.louDoneForGood" : ended.state;
}

interface Listing {
  turn: LouTurn;
  quote: Quote;
  /** The proposals the person unticked. Confirm leaves them out. */
  out: readonly string[];
  onTick: (id: string, on: boolean) => void;
  isBusy: boolean;
  /** Something of this step can be put back or was, so a change that can't be says so. */
  isUndoAbout: boolean;
  /** The step's button says what this is, so the list does not say it again. */
  isNamedByButton: boolean;
  /** A step above already says what this one can end in, in the same words. */
  hidesHears: boolean;
}

/**
 * One proposal of a list: a tick box while it waits among others, and the sign of how
 * it ended afterwards, in the same place. Settled, it is one line. Where it shares its
 * change with the rows around it, it is one line while it waits as well.
 */
function Row({
  one,
  listing,
  hasTick,
  isShared,
  hasOwnWas,
  saidAbove,
}: {
  one: LouWaiting;
  listing: Listing;
  hasTick: boolean;
  /** Its first change is said once above it, for every row of its group. */
  isShared: boolean;
  /** What it held before differs from the rows around it, so it says its own. */
  hasOwnWas: boolean;
  /** The sentence the row above already gives. */
  saidAbove: MessageKey | null;
}) {
  const t = useT();
  const { turn, quote, out, onTick, isBusy, isUndoAbout, isNamedByButton, hidesHears } = listing;
  const card: LouCard = hidesHears ? { ...one.card, hears: [] } : one.card;
  const decision = turn.decided[one.id];
  const isWaiting = decision === undefined;
  const isFolded = !isWaiting && ENDED[decision.ended].folds;
  const says = isWaiting ? null : saysOf(card, decision, isUndoAbout);
  const isBack = !isWaiting && DID_NOT_HAPPEN.has(decision.ended);
  const [line] = card.lines;
  const was = hasOwnWas && isWaiting && line !== undefined && line.was !== null && line.was.length > 0 ? line.was : undefined;
  // Folded, what set one thing still says it: the task's new day, or whose conversation a text went to.
  const values = card.lines.filter((each) => !each.words);
  const set = isFolded && !isShared && values.length === 1 ? values[0] : undefined;
  // Under a shared change, a row says only what it gets besides.
  const rest: LouCard = isShared ? { ...card, lines: card.lines.slice(1), hears: [], notes: [], written: null } : card;
  // What makes something new is about no record, and is called by what it does.
  const hasName = card.about !== null || !isWaiting || !isNamedByButton;

  let lead = null;
  if (!isWaiting) {
    lead = (
      <span className="mt-0.5 shrink-0">
        <EndedIcon ended={decision.ended} isSaid={says !== null} />
      </span>
    );
  } else if (hasTick) {
    lead = (
      <Checkbox
        className="mt-0.5"
        checked={!out.includes(one.id)}
        disabled={isBusy}
        onCheckedChange={(on) => onTick(one.id, on === true)}
      />
    );
  }

  const body = (
    <span className="block min-w-0 grow space-y-1">
      {hasName && (
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 grow">
            <span className={isBack ? "text-app-muted" : "text-app-ink"}>
              {card.about === null ? card.title : <Value value={card.about} quote={quote} isPlain={isFolded} />}
            </span>
            {was !== undefined && (
              <span className="block text-[13px] text-app-muted md:ml-2 md:inline">
                {t("shell.louWas")}{" "}
                {was.map((value, entry) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <Fragment key={entry}>
                    {entry > 0 && ", "}
                    <Value value={value} quote={quote} />
                  </Fragment>
                ))}
              </span>
            )}
            {set !== undefined && (
              <span className="block text-[13px] text-app-muted md:ml-2 md:inline">
                {set.label} {set.now.map((value) => shown(value, quote)).join(", ")}
              </span>
            )}
          </span>
          {isFolded && says !== null && <span className="shrink-0 text-[13px] text-app-muted">{t(says)}</span>}
        </span>
      )}
      {!isFolded && says !== null && says !== saidAbove && <span className="block text-app-ink">{t(says)}</span>}
      {!isFolded && <Lines card={rest} quote={quote} />}
      {/* What a change that went through can still end in stays said: a text may be waiting for somebody to send it. */}
      {decision?.ended === "done" && <Lines card={{ ...rest, lines: [], notes: [], written: null }} quote={quote} />}
    </span>
  );

  return isWaiting && hasTick ? (
    <label className="flex cursor-pointer gap-3">
      {lead}
      {body}
    </label>
  ) : (
    <div className="flex gap-3">
      {lead}
      {body}
    </div>
  );
}

function ForAll({ says }: { says: MessageKey }) {
  const t = useT();
  return <p className="text-app-ink">{t(says)}</p>;
}

/**
 * The proposals that would set the same thing: what it is once, then each record it is
 * for. A proposal that shares its change with no other is a group of one.
 */
function Group({ cards, listing, hasTick, title }: { cards: readonly LouWaiting[]; listing: Listing; hasTick: boolean; title: string | null }) {
  const [first] = cards;
  if (first === undefined) return null;
  const isShared = cards.length > 1;
  // What every record of the group held before is said once too.
  const [line] = first.card.lines;
  const isWasShared = cards.every((one) => JSON.stringify(one.card.lines[0]?.was) === JSON.stringify(line?.was));
  // Once every row is settled, what is left above them is the change itself.
  const isSettled = cards.every((one) => {
    const decision = listing.turn.decided[one.id];
    return decision !== undefined && ENDED[decision.ended].folds;
  });
  // What is known of every row alike is said once, for them all.
  const all = cards.map((one) => {
    const decision = listing.turn.decided[one.id];
    return decision === undefined || ENDED[decision.ended].folds ? null : saysOf(one.card, decision, listing.isUndoAbout);
  });
  const [saysAll] = all;
  const forAll = isShared && saysAll !== undefined && saysAll !== null && all.every((says) => says === saysAll) ? saysAll : null;
  return (
    <div className="space-y-2">
      {(title !== null || isShared) && (
        <div className="space-y-1">
          {title !== null && <p className="font-medium text-app-ink">{title}</p>}
          {isShared && <Lines card={{ ...first.card, lines: first.card.lines.slice(0, 1) }} quote={listing.quote} withWas={isWasShared} isSettled={isSettled} />}
          {forAll !== null && <ForAll says={forAll} />}
        </div>
      )}
      <ul className="space-y-2">
        {cards.map((one, at) => {
          const before = cards[at - 1];
          const above = before === undefined ? undefined : listing.turn.decided[before.id];
          return (
            <li key={one.id}>
              <Row
                one={one}
                listing={listing}
                hasTick={hasTick}
                isShared={isShared}
                hasOwnWas={isShared && !isWasShared}
                saidAbove={forAll ?? (before === undefined || above === undefined ? null : saysOf(before.card, above, listing.isUndoAbout))}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Every proposal of a step of several was dismissed: nothing of it happened, and it is one line. */
const isDismissedWhole = (cards: readonly LouWaiting[], decided: LouTurn["decided"]) =>
  cards.length > 1 && cards.every((one) => decided[one.id]?.ended === "dismissed");

/**
 * What each group of a step is headed with. A run of the same kind of change says what
 * it is once, also from one step to the next, and not at all where the step's button
 * or the row itself says it.
 */
function headingsOf(
  cards: readonly LouWaiting[],
  decided: LouTurn["decided"],
  saidAbove: string | null,
): { headings: (string | null)[]; said: string | null } {
  if (isDismissedWhole(cards, decided)) return { headings: [], said: null };
  let said = saidAbove;
  const headings = louSameChanges(cards).map(([one]) => {
    // What is about no record is called by what it does, on its button or on its row.
    const title = one !== undefined && one.card.about !== null ? one.card.title : null;
    const heading = title === said ? null : title;
    said = title;
    return heading;
  });
  return { headings, said };
}

/** How long after a press ended no button of the same answer takes one that confirms, sends or undoes. */
export const LOU_PRESS_AFTER_MS = 700;

/** One for a whole answer: the button that takes the next press may stand where the last one stood. */
interface Guard {
  settle: () => void;
  isOpen: () => boolean;
}

/**
 * What one press covers, with its own buttons right under it: the changes inside the
 * crew of an answer together, or one other proposal alone. Its button says what the
 * press does. Once pressed, each proposal says how it ended, and Undo stands where
 * Confirm stood, for the changes it can put back.
 */
function Step({
  turn,
  cards,
  quote,
  isMain,
  saidTitle,
  hidesHears,
  isBehind,
  guard,
  actions,
}: {
  turn: LouTurn;
  cards: readonly LouWaiting[];
  quote: Quote;
  isMain: boolean;
  /** What the step above last called its kind of change, so the same is not said again. */
  saidTitle: string | null;
  /** A step above already says what this one can end in. */
  hidesHears: boolean;
  /** One of the same kind above still waits, so this one has no buttons until its turn. */
  isBehind: boolean;
  guard: Guard;
  actions: LouActions;
}) {
  const t = useT();
  const [out, setOut] = useState<readonly string[]>([]);
  const [first] = cards;
  if (first === undefined) return null;

  const open = cards.filter((one) => turn.decided[one.id] === undefined);
  const picked = open.filter((one) => !out.includes(one.id));
  const back = cards.filter((one) => turn.decided[one.id]?.undo);
  const isBusy = cards.some((one) => turn.pressing.includes(one.id));
  // What is about no record is called by what it does, so its button says that. Anything else is confirmed.
  const isNamedByTitle = first.card.about === null;
  // Only what stays inside the crew is ever put back.
  const isForGood = !louGoesTogether(first.card) && !isNamedByTitle;
  const isUnanswered = open.some((one) => turn.unanswered.includes(one.id));
  const ids = (some: readonly LouWaiting[]) => some.map((one) => one.id);
  const counted: Counted = (one, several, count) => (count === 1 ? t(one) : t(several, { count }));

  const run = async (press: Promise<LouPressProblem | null>) => {
    const problem = await press;
    guard.settle();
    if (problem !== null) toast.error(t(PROBLEMS[problem]));
  };
  // A second press meant for the button before lands a moment after the first, where another button now stands.
  const undo = () => {
    if (guard.isOpen()) void run(actions.undo(turn.id, ids(back)));
  };
  const confirm = () => {
    if (guard.isOpen()) void run(actions.confirm(turn.id, ids(picked), ids(open.filter((one) => out.includes(one.id))), first.set));
  };

  const listing: Listing = {
    turn,
    quote,
    out,
    onTick: (id, on) => setOut((now) => (on ? now.filter((other) => other !== id) : [...now, id])),
    isBusy,
    isUndoAbout: cards.some((one) => turn.decided[one.id]?.undo || turn.decided[one.id]?.ended === "undone"),
    isNamedByButton: isNamedByTitle && !isBehind,
    hidesHears,
  };
  const groups = louSameChanges(cards);
  const { headings } = headingsOf(cards, turn.decided, saidTitle);

  // A step of several that was dismissed whole is one line: nothing of it happened.
  if (isDismissedWhole(cards, turn.decided)) {
    return (
      <div className="flex items-baseline gap-3 px-4 py-3">
        <span className="shrink-0 self-center">
          <EndedIcon ended="dismissed" />
        </span>
        <span className="min-w-0 grow text-app-muted">{t("shell.louChanges", { count: cards.length })}</span>
        <span className="shrink-0 text-[13px] text-app-muted">{t("shell.louDismissed")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 px-4 py-3" aria-busy={isBusy}>
      {groups.map((group, at) => (
        <Group key={group[0]?.id} cards={group} listing={listing} hasTick={cards.length > 1} title={headings[at] ?? null} />
      ))}
      {/* Stays on the card until it is pressed again: a notice would go away, and asking Lou again could do it twice. */}
      {!isBehind && isUnanswered && !isBusy && (
        <p role="alert" className="flex gap-2 text-app-ink">
          <span className="mt-0.5 shrink-0">
            <EndedIcon ended="failed" />
          </span>
          {t("shell.louNoAnswer")}
        </p>
      )}
      {/* One of the same kind above still waits: this one shows all it would change, and gets its buttons when that one is decided. */}
      {!isBehind && (open.length > 0 || back.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {open.length > 0 && (
            <>
              <Button
                variant={isMain ? "default" : "outline"}
                disabled={isBusy || picked.length === 0}
                onClick={confirm}
              >
                {isNamedByTitle ? first.card.title : counted("shell.louConfirm", "shell.louConfirmChanges", picked.length)}
              </Button>
              <Button variant="ghost" disabled={isBusy} onClick={() => void run(actions.dismiss(turn.id, ids(open)))}>
                {t("shell.louDismiss")}
              </Button>
              {isForGood && <span className="text-[13px] text-app-muted">{t("shell.louDoneForGood")}</span>}
            </>
          )}
          {isBusy && <Loader2 role="status" aria-label={t("shell.louPressing")} className="ml-1 size-4 animate-spin text-app-muted" />}
          {/* Away from where Confirm stood. */}
          {open.length === 0 && back.length > 0 && (
            <Button variant="outline" className="ml-auto" disabled={isBusy} onClick={undo}>
              {counted("shell.louUndoChange", "shell.louUndoChanges", back.length)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * What Lou proposed with an answer, in the order it proposed it. Nothing of it happens
 * until its person confirms, one step at a time.
 */
export function LouProposals({
  turn,
  isDeciding,
  actions,
}: {
  turn: LouTurn;
  /** The newest answer with something left to decide. Its first step that still waits holds the page's main button. */
  isDeciding: boolean;
  actions: LouActions;
}) {
  const t = useT();
  const settledAt = useRef(0);
  const guard = useMemo<Guard>(
    () => ({
      settle: () => {
        settledAt.current = Date.now();
      },
      isOpen: () => Date.now() - settledAt.current >= LOU_PRESS_AFTER_MS,
    }),
    [],
  );
  const { result } = turn;
  if (result === null) return null;
  const quote = result.words?.quote ?? (["“", "”"] as const);
  const steps = louProposalBlocks(result.waiting);
  const firstOpen = steps.findIndex((cards) => cards.some((one) => turn.decided[one.id] === undefined));
  // Of the same kind of thing asked one after another, only the first that waits is open.
  const behind: boolean[] = [];
  let kind: string | null = null;
  let hasOpen = false;
  for (const cards of steps) {
    const one = cards.length === 1 ? cards[0] : undefined;
    const own = one === undefined ? null : JSON.stringify([one.card.title, one.card.press]);
    if (own !== kind) hasOpen = false;
    kind = own;
    const isWaiting = one !== undefined && turn.decided[one.id] === undefined;
    behind.push(isWaiting && hasOpen);
    if (isWaiting) hasOpen = true;
  }
  // What each step is told the one above it last said.
  const saidAbove: (string | null)[] = [];
  let said: string | null = null;
  for (const cards of steps) {
    saidAbove.push(said);
    ({ said } = headingsOf(cards, turn.decided, said));
  }
  // What a run of steps can all end in belongs to the run, and is said once: where its buttons are, and once
  // nothing of it waits, under the last of it that went through.
  const heardBy = steps.map((cards) => {
    const [one] = cards;
    return one === undefined || cards.length > 1 || one.card.hears.length === 0 ? null : { hears: JSON.stringify(one.card.hears), ended: turn.decided[one.id]?.ended };
  });
  const hearsSaid = heardBy.map((own, at) => {
    if (own === null) return false;
    let from = at;
    while (heardBy[from - 1]?.hears === own.hears) from -= 1;
    let to = at;
    while (heardBy[to + 1]?.hears === own.hears) to += 1;
    const run = heardBy.slice(from, to + 1);
    const waits = run.findIndex((each) => each?.ended === undefined);
    const holder = waits === -1 ? run.findLastIndex((each) => each?.ended === "done") : waits;
    return at - from !== holder;
  });
  return (
    <>
      {steps.length > 0 && (
        <div role="group" aria-label={t("shell.louProposes")} className="rounded-app-card border border-app-line bg-app-paper text-base md:text-sm">
          <ul className="divide-y divide-app-line">
            {steps.map((cards, at) => (
              <li key={cards[0]?.id ?? at}>
                <Step
                  turn={turn}
                  cards={cards}
                  quote={quote}
                  isMain={isDeciding && at === firstOpen}
                  saidTitle={saidAbove[at] ?? null}
                  hidesHears={hearsSaid[at]}
                  isBehind={behind[at]}
                  guard={guard}
                  actions={actions}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.lost && (
        <p role="alert" className="text-[13px] text-app-muted">
          {t("shell.louLost")}
        </p>
      )}
    </>
  );
}
