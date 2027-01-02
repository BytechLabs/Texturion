"use client";

import { SCHEDULED_BODY_MAX } from "@loonext/shared";
import { ChevronDown, MessageCircleOff } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { undoableToast } from "@/components/ui/optimistic-undo";
import type { UndoableToastOptions } from "@/components/ui/optimistic-undo";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { useDropOfferedTexts, useRefreshOffers, useSendOfferedTexts } from "@/lib/api/scheduled-messages";
import type { TextOffer } from "@/lib/api/types";
import { useCompanyId } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { browserTimezone } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { dayInZone } from "./day-keys";
import { formatWhen, upperFirst } from "./task-when";

const QUESTION = "ask-to-text";

/**
 * What is being asked now: every text nobody has answered for, the customers who opted out
 * and so can't be asked about, and the change made last.
 */
interface Asked { offers: readonly TextOffer[]; optedOut: readonly TextOffer[]; done?: UndoableToastOptions }
const NOTHING: Asked = { offers: [], optedOut: [] };
let asked = NOTHING;
const watchers = new Set<() => void>();

function setAsked(next: Asked) {
  asked = next;
  for (const tell of watchers) tell();
}

function watch(tell: () => void) {
  watchers.add(tell);
  return () => { watchers.delete(tell); };
}

const nowAsked = () => asked.offers;
const noneAsked = () => NOTHING.offers;

/** What somebody is being asked about right now, so that nothing else asks it as well. */
export function useAskedNow(): readonly TextOffer[] {
  return useSyncExternalStore(watch, nowAsked, noneAsked);
}

/**
 * D317: nothing texts a customer until somebody has read it and pressed Send. Whatever
 * changes tasks answers with the texts it would send, and they are asked about here, in one
 * question however many customers there are. Without an answer nothing goes, and each text
 * waits in its conversation.
 *
 * `tasks` are the tasks that changed: a text about how one of them was before is no longer
 * asked about. `done` says what happened and takes it back. Somebody who opted out is only
 * named, because no text reaches them.
 */
export function askToText({ tasks, offers: texts = [], done, t }: {
  tasks: readonly (string | null)[];
  offers?: readonly TextOffer[];
  done?: UndoableToastOptions;
  t: Translate;
}) {
  const changed = new Set([...tasks, ...texts.map(({ task_id }) => task_id)]);
  const still = (before: readonly TextOffer[]) => before.filter(({ task_id }) => !changed.has(task_id));
  const offers = texts.filter(({ opted_out }) => !opted_out);
  const optedOut = texts.filter(({ opted_out }) => opted_out);
  const isAsking = offers.length > 0;
  show({
    offers: [...still(asked.offers), ...offers],
    optedOut: [...still(asked.optedOut), ...(isAsking ? optedOut : [])],
    done: isAsking ? done : undefined,
  });
  if (isAsking) return;
  const missed = whoOptedOut(optedOut, t);
  if (done) undoableToast(missed ? { ...done, message: `${done.message} ${missed}` } : done);
  else if (missed) toast(missed);
}

function whoOptedOut(offers: readonly TextOffer[], t: Translate): string | null {
  if (offers.length === 0) return null;
  return offers.length === 1
    ? t("tasks.askTextOptedOut", { name: nameOf(offers[0], t) })
    : t("tasks.askTextOptedOutMany", { count: offers.length });
}

function show(next: Asked) {
  if (next.offers.length === 0) {
    if (asked.offers.length > 0) toast.dismiss(QUESTION);
    setAsked(NOTHING);
    return;
  }
  setAsked(next);
  const { offers, optedOut, done: change } = next;
  toast.custom(() => (
    <Question
      offers={offers}
      optedOut={optedOut}
      done={change && {
        ...change,
        onUndo: () => {
          toast.dismiss(QUESTION);
          return change.onUndo();
        },
      }}
    />
  ), {
    id: QUESTION,
    duration: Infinity,
    // It grows upward, so its buttons stay where they are.
    style: { height: "auto" },
    // Swiped away is no answer: the texts stay where they are, in their conversations.
    onDismiss: () => setAsked(NOTHING),
  });
}

function whenIs(at: string, t: Translate): string {
  const day = dayInZone(new Date(at), browserTimezone());
  return formatWhen({ day, at, booked: false }, { now: new Date() }, t, { signed: false });
}

/** "Thu 9 AM": what one text says, on the clock it says it in. */
function whatItSays({ visit, body }: TextOffer, t: Translate): string {
  if (!visit) return body;
  const { at, on, timezone: timeZone } = visit;
  const day = at ? dayInZone(new Date(at), timeZone) : on;
  return day ? upperFirst(formatWhen({ day, at, booked: true }, { now: new Date(), timeZone }, t)) : t("tasks.askTextOff");
}

const nameOf = ({ recipient, phone_e164 }: TextOffer, t: Translate) =>
  recipient ?? (phone_e164 ? formatPhone(phone_e164) : t("tasks.planTheCustomer"));

function Question({ offers, optedOut, done }: Asked) {
  const t = useT();
  const titleId = useId();
  const send = useSendOfferedTexts();
  const drop = useDropOfferedTexts();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = send.isPending || drop.isPending;
  const [first] = offers;
  const isOne = offers.length === 1;
  const chosen = isOne ? offers : offers.filter(({ id }) => !skipped.includes(id));
  const isEmpty = chosen.some(({ id, body }) => (drafts[id] ?? body).trim() === "");
  /** The same for all of them is said once. */
  const when = offers.every(({ sends_at }) => sends_at === first.sends_at) ? first.sends_at : undefined;
  const missed = whoOptedOut(optedOut, t);

  // Nobody is texted unseen: while there are more of them below, the list fades out.
  const list = useRef<HTMLUListElement>(null);
  const [isMoreBelow, setIsMoreBelow] = useState(false);
  function lookBelow() {
    const box = list.current;
    setIsMoreBelow(box !== null && box.scrollHeight - box.scrollTop - box.clientHeight > 4);
  }
  useLayoutEffect(lookBelow, [offers, opened]);

  // It was asked in one workspace, and is answered there.
  const companyId = useCompanyId();
  const askedIn = useRef(companyId);
  useEffect(() => {
    if (companyId !== askedIn.current) toast.dismiss(QUESTION);
  }, [companyId]);

  // Without an answer they wait in their conversations, which have said nothing of them until now.
  const refresh = useRefreshOffers();
  useEffect(() => refresh, [refresh]);

  const close = () => toast.dismiss(QUESTION);

  function onSend() {
    setProblem(null);
    const left = offers.filter((offer) => !chosen.includes(offer));
    send.mutate({
      texts: chosen.map(({ id, body, task_id }) => ({ id, task_id, body: drafts[id] === body ? undefined : drafts[id] })),
      drop: left.map(({ id }) => id),
    }, {
      onSuccess: ({ sent }) => {
        close();
        if (sent.length === 0) toast.error(t("tasks.askTextGone"));
        else if (when) toast.success(t("thread.scheduledGoesOut", { when: whenIs(when, t) }));
        else if (sent.length === 1) toast.success(t("tasks.askTextSending", { name: nameOf(offers.find(({ id }) => id === sent[0].id) ?? first, t) }));
        else toast.success(t("tasks.askTextSendingMany", { count: sent.length }));
      },
      onError: () => setProblem(t("tasks.askTextFailed")),
    });
  }

  function onDrop() {
    setProblem(null);
    drop.mutate(offers.map(({ id }) => id), { onSuccess: close, onError: () => setProblem(t("common.somethingWentWrong")) });
  }

  const words = ({ id, body }: TextOffer) => (
    <Textarea aria-label={t("thread.scheduledEditText")} className="min-h-0 resize-none" value={drafts[id] ?? body} maxLength={SCHEDULED_BODY_MAX}
      disabled={busy} onChange={(event) => setDrafts({ ...drafts, [id]: event.target.value })} />
  );

  return (
    <div role="group" aria-labelledby={titleId}
      className="w-full space-y-2.5 rounded-app-card border border-app-line bg-popover p-3.5 text-sm text-popover-foreground shadow-lg">
      {done && (
        <div className="flex items-start justify-between gap-3 text-app-muted">
          <p className="min-w-0 break-words">{done.message}</p>
          <button type="button" disabled={busy} onClick={() => void done.onUndo()}
            className="tap-target shrink-0 rounded-sm font-medium text-app-ink underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {done.undoLabel}
          </button>
        </div>
      )}
      <p id={titleId} className="font-medium break-words">
        {isOne ? t("tasks.askText", { name: nameOf(first, t) }) : t("tasks.askTextMany", { count: offers.length })}
      </p>
      {isOne ? words(first) : (
        <ul ref={list} onScroll={lookBelow}
          className={cn("-mx-1 max-h-[35dvh] space-y-2.5 overflow-y-auto px-1 [scrollbar-width:thin]",
            isMoreBelow && "[mask-image:linear-gradient(to_bottom,black_calc(100%-3.5rem),transparent)]")}>
          {offers.map((offer) => (
            <li key={offer.id} className="space-y-2">
              <div className="flex items-start gap-2.5">
                <label className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Checkbox className="mt-0.5" checked={!skipped.includes(offer.id)} disabled={busy} onCheckedChange={(checked) =>
                    setSkipped(checked === true ? skipped.filter((id) => id !== offer.id) : [...skipped, offer.id])} />
                  <span className="min-w-0 break-words">
                    <span className="block font-medium">{nameOf(offer, t)}</span>
                    <span className="block text-app-muted">{whatItSays(offer, t)}</span>
                    {when === undefined && offer.sends_at && <span className="block text-app-muted">{t("tasks.askTextWhen", { when: whenIs(offer.sends_at, t) })}</span>}
                  </span>
                </label>
                <button type="button" aria-expanded={opened === offer.id} aria-label={t("tasks.askTextShow", { name: nameOf(offer, t) })}
                  onClick={() => setOpened(opened === offer.id ? null : offer.id)}
                  className="tap-target shrink-0 rounded-sm p-1 text-app-muted hover:text-app-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <ChevronDown className={cn("size-4 transition-transform", opened === offer.id && "rotate-180")} strokeWidth={1.75} aria-hidden />
                </button>
              </div>
              {opened === offer.id && words(offer)}
            </li>
          ))}
        </ul>
      )}
      {when && <p className="text-app-muted">{t("tasks.askTextWhen", { when: whenIs(when, t) })}</p>}
      {missed && (
        <p className="flex items-start gap-1.5 text-app-muted">
          <MessageCircleOff className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 break-words">{missed}</span>
        </p>
      )}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || chosen.length === 0 || isEmpty} onClick={onSend}>
          {t("thread.send")}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDrop}>
          {t("thread.scheduledDontSend")}
        </Button>
      </div>
    </div>
  );
}
