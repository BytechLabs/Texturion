"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Wordmark } from "@/components/shell/wordmark";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { LocaleProvider, useT } from "@/i18n/provider";
import {
  allowAppRequest,
  lookAtAppRequest,
  refusalOf,
  refuseAppRequest,
  storeAppRequest,
} from "@/lib/api/app-requests";
import type { AppRequestRefusal, AppRequestShown, NumbersChosen } from "@/lib/api/app-requests";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import type { Membership, Page, PhoneNumberSummary } from "@/lib/api/types";
import { useSession } from "@/lib/auth/use-session-ready";
import { readCompanyCookie, resolveActiveCompanyId } from "@/lib/company/cookie";
import { arrivalTaken } from "@/lib/connect/arrival";
import { scopeLines } from "@/lib/connect/scope-lines";
import { keepThroughSignIn, readArrival, takeKept, wayBack } from "@/lib/connect/ticket";
import type { Arrival } from "@/lib/connect/ticket";
import { timeInWords } from "@/lib/format/time";

import { NumbersRow } from "./numbers-row";
import { SCOPE_SIGNS } from "./scope-signs";

/** Where signing in brings somebody back to. */
const SIGN_IN = `/login?next=${encodeURIComponent("/connect")}`;

/** The press is no longer offered this long before the link ends, since two clocks never agree. */
const STOPS_EARLY_MS = 30_000;

/** Why there is nothing to press. */
type WhyEnded = "link" | "ran_out" | "wait" | "ask_an_admin" | "crew_apps_off";

/** Stands where the app's address goes while a sentence is put together. No catalogue entry holds it. */
const HOST_GOES_HERE = "\uE000";

/**
 * A sentence that names where the app is. The address is text like the rest,
 * and it stays on one line wherever it fits on one, with what ends the sentence.
 */
function Naming({ host, sentence }: { host: string; sentence: (host: string) => string }) {
  const [before = "", after = ""] = sentence(HOST_GOES_HERE).split(HOST_GOES_HERE);
  const closes = /^\S*/.exec(after)?.[0] ?? "";
  return (
    <>
      {before}
      <span className="inline-block max-w-full break-words">
        {host}
        {closes}
      </span>
      {after.slice(closes.length)}
    </>
  );
}

/** This tab's own storage, or nothing where the browser keeps none. */
function tabStore(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    return globalThis.sessionStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  }
}

/**
 * What this visit carries, read once. The address was read and cleaned before
 * the page started (`takeArrivalOffTheAddress`), so this takes what was read
 * from memory. Where nothing read it first, it reads and cleans here: at once,
 * and once more in a step of its own so the router takes the clean address as
 * its own and never writes the first one back.
 */
function useArrival(): Arrival | undefined {
  const [arrival, setArrival] = useState<Arrival>();
  const hasRead = useRef(false);
  useEffect(() => {
    if (hasRead.current) return;
    hasRead.current = true;
    const { location, history } = globalThis;
    const carried = (arrivalTaken() ?? { arrival: readArrival(location) }).arrival;
    if (location.hash !== "" || location.search !== "") {
      history.replaceState(history.state, "", location.pathname);
      setTimeout(() => history.replaceState(null, "", location.pathname), 0);
    }
    const kept = takeKept(tabStore(), Date.now());
    setArrival(carried ?? (kept === null ? null : { ticket: kept }));
  }, []);
  return arrival;
}

/** To the app's own address, in place of this page: Back must not return to a request that is answered. */
const leaveForGood = (address: string): void => globalThis.location.replace(address);

/** The page where somebody lets an app in, or doesn't (D275). Nothing happens without a press. */
export function AllowPage({ leave = leaveForGood }: {
  /** Sends the browser back to the app. */
  leave?: (address: string) => void;
}) {
  const arrival = useArrival();
  const session = useSession();
  const router = useRouter();
  const me = useMe(session.state === "ready", session.userId ?? undefined);
  const [chosen, setChosen] = useState<string | null>(() => readCompanyCookie());

  const ticket = arrival && "ticket" in arrival ? arrival.ticket : null;
  const problem = arrival && "problem" in arrival ? arrival.problem : "link";
  const isSignedOut = session.state === "signed-out";
  const goesToSignIn = isSignedOut && ticket !== null;
  useEffect(() => {
    if (!goesToSignIn) return;
    keepThroughSignIn(tabStore(), ticket, Date.now());
    router.replace(SIGN_IN);
  }, [goesToSignIn, ticket, router]);

  const memberships = me.data?.memberships ?? [];
  const hasNoWorkspace = me.isSuccess && memberships.length === 0;
  useEffect(() => {
    if (hasNoWorkspace) router.replace("/onboarding");
  }, [hasNoWorkspace, router]);

  const workspace = memberships.find((one) => one.company_id === resolveActiveCompanyId(memberships, chosen));
  const deviceLocale = typeof navigator === "undefined" ? null : navigator.language;

  let body: React.ReactNode;
  if (arrival === undefined || goesToSignIn) {
    body = <Waiting />;
  } else if (ticket === null) {
    // Nothing to sign in for: the words are the same for anybody.
    body = <Ended why={problem} />;
  } else if (me.isError) {
    body = <LoadError onRetry={() => void me.refetch()} />;
  } else if (workspace) {
    body = (
      <Asked
        key={workspace.company_id}
        ticket={ticket}
        workspace={workspace}
        person={me.data?.display_name ?? ""}
        workspaces={memberships}
        onWorkspace={setChosen}
        leave={leave}
      />
    );
  } else {
    body = <Waiting />;
  }

  return (
    <LocaleProvider userLocale={me.data?.locale ?? null} companyLocale={workspace?.locale ?? null} deviceLocale={deviceLocale}>
      <main className="mx-auto flex min-h-svh w-full max-w-md flex-col px-4 pb-16 pt-6 sm:pt-[10vh]">
        <Wordmark href="/" className="mb-6 self-center text-xl sm:mb-8" />
        <div className="rounded-app-card border border-border bg-card p-6">{body}</div>
      </main>
    </LocaleProvider>
  );
}

function Waiting() {
  return (
    <div aria-busy className="grid gap-4">
      <Skeleton className="h-7 w-4/5" />
      <Skeleton className="h-5 w-3/5" />
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="mt-4 h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

/** A state with nothing to allow: what happened and what to do. */
function Over({ title, detail, children }: {
  title: string;
  detail: React.ReactNode;
  children?: React.ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [title]);
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        {title}
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{detail}</p>
      {children}
    </>
  );
}

/** The link itself is of no use: not one of ours, run out, tried too often, or for somebody else to press. */
function Ended({ why, host, workspace, children }: {
  why: WhyEnded;
  /** Where the app is, once the request was shown. */
  host?: string;
  workspace?: string;
  /** The way to look again, where there is one. */
  children?: React.ReactNode;
}) {
  const t = useT();
  if (why === "ran_out") {
    const detail = host === undefined
      ? t("connect.ranOutDetailApp")
      : <Naming host={host} sentence={(named) => t("connect.ranOutDetail", { host: named })} />;
    return <Over title={t("connect.ranOutTitle")} detail={detail} />;
  }
  if (why === "wait") {
    return <Over title={t("connect.waitTitle")} detail={t(children ? "connect.waitAMinute" : "connect.waitDetailApp")}>{children}</Over>;
  }
  if (why === "ask_an_admin" && workspace !== undefined) {
    return <Over title={t("connect.adminTitle")} detail={t("connect.adminDetail", { workspace })}>{children}</Over>;
  }
  // A crew member's own app, which the workspace's switch for crew apps would let in (D364).
  if (why === "crew_apps_off" && workspace !== undefined) {
    return <Over title={t("connect.crewOffTitle")} detail={t("connect.crewOffDetail", { workspace })}>{children}</Over>;
  }
  return <Over title={t("connect.linkTitle")} detail={t("connect.linkDetail")} />;
}

type Looked =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "over"; why: WhyEnded }
  | { state: "shown"; request: AppRequestShown; numbers: PhoneNumberSummary[] };

/** The numbers a bot could be held to: the ones this workspace texts and calls from. */
async function numbersOf(companyId: string): Promise<PhoneNumberSummary[]> {
  const page = await apiFetch<Page<PhoneNumberSummary>>("/v1/numbers", { companyId });
  return page.data.filter((number) => number.number_e164 !== null);
}

const OVER: readonly AppRequestRefusal[] = ["link", "ran_out", "ask_an_admin", "crew_apps_off"];
const isOver = (refusal: AppRequestRefusal | null): refusal is "link" | "ran_out" | "ask_an_admin" | "crew_apps_off" =>
  OVER.some((word) => word === refusal);

/** A press refused for longer than a link lasts. Pressing Allow again would only say the same. */
type Lasting = "too_many_today" | "too_many_at_once" | "too_many_changes" | "off";
const LASTING: readonly AppRequestRefusal[] = ["too_many_today", "too_many_at_once", "too_many_changes", "off"];
const isLasting = (refusal: AppRequestRefusal | null): refusal is Lasting => LASTING.some((word) => word === refusal);

function Asked({ ticket, workspace, person, workspaces, onWorkspace, leave }: {
  ticket: string;
  workspace: Membership;
  person: string;
  workspaces: Membership[];
  onWorkspace: (companyId: string) => void;
  leave: (address: string) => void;
}) {
  const t = useT();
  const companyId = workspace.company_id;
  const [looked, setLooked] = useState<Looked>({ state: "loading" });
  const [tries, setTries] = useState(0);
  const [chosen, setChosen] = useState<NumbersChosen>({ all_numbers: true, number_ids: [] });
  const [busy, setBusy] = useState<"allow" | "cancel" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Set once the browser is on its way back to the app: which press sent it. */
  const [leftBy, setLeftBy] = useState<"allow" | "cancel" | null>(null);
  const [isPastItsTime, setIsPastItsTime] = useState(false);
  /** The stored request. It exists from the first press, and the workspace cannot change after it. */
  const [stored, setStored] = useState<string | null>(null);
  /** Why Allow is no longer offered after a press: the server's word, or its own sentence. */
  const [stopped, setStopped] = useState<Lasting | { sentence: string } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    const look = async (): Promise<Looked> => {
      try {
        const request = await lookAtAppRequest(companyId, ticket);
        // A bot is held to numbers, so the page has to be able to offer them.
        const numbers = request.app.kind === "company" ? await numbersOf(companyId) : [];
        return { state: "shown", request, numbers };
      } catch (error) {
        const refusal = refusalOf(error);
        if (isOver(refusal)) return { state: "over", why: refusal };
        return refusal === "wait" ? { state: "over", why: "wait" } : { state: "failed" };
      }
    };
    void look().then((seen) => {
      if (isCurrent) setLooked(seen);
    });
    return () => {
      isCurrent = false;
    };
  }, [companyId, ticket, tries]);

  const endsAt = looked.state === "shown" ? looked.request.ends_at : null;
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setTimeout(() => setIsPastItsTime(true), Math.max(0, Date.parse(endsAt) - STOPS_EARLY_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [endsAt]);

  const again = () => {
    setLooked({ state: "loading" });
    setTries((count) => count + 1);
  };
  const canChange = stored === null && busy === null && workspaces.length > 1;
  const change = (words: string) => (
    <WorkspaceChoice words={words} workspaces={workspaces} active={companyId} onChoose={onWorkspace} />
  );

  if (looked.state === "loading") return <Waiting />;
  if (looked.state === "failed") return <LoadError variant="inline" onRetry={again} />;
  if (looked.state === "over") {
    return (
      <Ended why={looked.why} workspace={workspace.name}>
        {looked.why === "wait" && (
          <Button variant="outline" className="mt-6 h-11" onClick={again}>
            {t("common.retry")}
          </Button>
        )}
        {(looked.why === "ask_an_admin" || looked.why === "crew_apps_off") && canChange && (
          <div className="mt-4">{change(t("connect.changeWorkspace"))}</div>
        )}
      </Ended>
    );
  }

  const { request, numbers } = looked;
  const host = request.returns_to;
  if (leftBy !== null) {
    const words = leftBy === "allow" ? "connect.allowedGoingBack" : "connect.goingBack";
    return (
      <p role="status" className="text-[15px] text-muted-foreground">
        <Naming host={host} sentence={(named) => t(words, { host: named })} />
      </p>
    );
  }
  const lines = scopeLines(request.scopes, t);
  // Something is asked that this page has no words for: nothing is offered.
  if (lines === null) return <Ended why="link" />;

  const sentenceFor = (refusal: AppRequestRefusal): string => {
    if (refusal === "numbers") return t("connect.numbersPickOne");
    if (refusal === "wait") return t("connect.waitDetail");
    return t("connect.failed");
  };

  async function answer(press: "allow" | "cancel") {
    setBusy(press);
    setNotice(null);
    try {
      const id = stored ?? (await storeAppRequest(companyId, ticket));
      setStored(id);
      const goTo = press === "allow" ? await allowAppRequest(companyId, id, chosen) : await refuseAppRequest(companyId, id);
      const back = wayBack(goTo, host);
      if (back === null) {
        // Answered, and the answer names no place this page would send anybody.
        setLooked({ state: "over", why: "link" });
        return;
      }
      setLeftBy(press);
      leave(back);
    } catch (error) {
      const refusal = refusalOf(error);
      if (isOver(refusal)) setLooked({ state: "over", why: refusal });
      else if (isLasting(refusal)) setStopped(refusal);
      else if (refusal !== null) setNotice(sentenceFor(refusal));
      // Changes to the workspace are stopped: the server's own sentence says until when.
      else if (error instanceof ApiError && error.code === "conflict") setStopped({ sentence: error.message });
      // The server's own sentence: the code was not entered.
      else if (error instanceof ApiError && error.code !== "internal_error") setNotice(error.message);
      else setNotice(t("connect.failed"));
    } finally {
      setBusy(null);
    }
  }

  const alert = notice !== null && (
    <p role="alert" className="mt-4 text-[15px] text-destructive">
      {notice}
    </p>
  );
  if (stopped !== null) {
    let title = t("connect.offTitle", { app: request.app.name });
    let detail: string;
    if (typeof stopped === "object") {
      detail = stopped.sentence;
    } else if (stopped === "too_many_today") {
      title = t("connect.tooManyTodayTitle");
      detail = t("connect.tooManyToday");
    } else if (stopped === "too_many_at_once") {
      title = t("connect.tooManyAtOnceTitle");
      detail = t("connect.tooManyAtOnce");
    } else if (stopped === "too_many_changes") {
      const nextHour = new Date(Math.ceil((Date.now() + 1) / 3_600_000) * 3_600_000).toISOString();
      title = t("connect.tooManyChangesTitle");
      detail = t("connect.tooManyChanges", { workspace: workspace.name, time: timeInWords(nextHour, t, "timeOnly") });
    } else {
      detail = t("connect.off");
    }
    // The way back tells the app it was not let in, as Cancel does. Without a
    // stored request there is nothing to answer, so there is no button.
    return (
      <Over title={title} detail={detail}>
        {stored !== null && <Button
          variant="outline"
          className="mt-6 h-auto min-h-11 max-w-full whitespace-normal break-words bg-transparent py-2"
          disabled={busy !== null}
          aria-busy={busy === "cancel"}
          onClick={() => void answer("cancel")}
        >
          {t("connect.backTo", { app: request.app.name })}
        </Button>}
        {alert}
      </Over>
    );
  }
  if (isPastItsTime && busy === null) return <Ended why="ran_out" host={host} />;

  const isForPerson = request.app.kind === "person";
  let title: string;
  if (!isForPerson) title = t("connect.titleCompany", { app: request.app.name, workspace: workspace.name });
  else if (person === "") title = t("connect.titleYou", { app: request.app.name });
  else title = t("connect.titlePerson", { app: request.app.name, person });

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {isForPerson && !canChange && (
        <p className="mt-1 text-[15px] text-muted-foreground">{t("connect.atWorkspace", { workspace: workspace.name })}</p>
      )}
      {canChange && (
        <div className="mt-1 text-[15px]">{change(isForPerson ? t("connect.atWorkspace", { workspace: workspace.name }) : t("connect.changeWorkspace"))}</div>
      )}
      <ul className="mt-6 grid gap-3">
        {lines.map(({ id, sign, text }) => {
          const Sign = SCOPE_SIGNS[sign];
          return (
            <li key={id} className="flex gap-3 text-[15px] leading-snug">
              <Sign className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
              {text}
            </li>
          );
        })}
      </ul>
      {!isForPerson && (
        <NumbersRow app={request.app.name} numbers={numbers} chosen={chosen} onChange={setChosen} disabled={busy !== null} />
      )}
      <div className="mt-6 grid gap-3">
        <Button className="h-12 text-[15px]" disabled={busy !== null} aria-busy={busy === "allow"} onClick={() => void answer("allow")}>
          {t("connect.allow")}
        </Button>
        <Button variant="outline" className="h-12 bg-transparent text-[15px]" disabled={busy !== null} aria-busy={busy === "cancel"} onClick={() => void answer("cancel")}>
          {t("common.cancel")}
        </Button>
      </div>
      {alert}
      <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
        {t("connect.onlyIfYouStarted")}{" "}
        <span className="inline-block max-w-full">
          <Naming host={host} sentence={(named) => t("connect.goesBackTo", { host: named })} />
        </span>
      </p>
    </>
  );
}

/** For somebody in several workspaces: which one the app is let into. */
function WorkspaceChoice({ words, workspaces, active, onChoose }: {
  /** What the control says: where the app is let in, or that it can be changed. */
  words: string;
  workspaces: Membership[];
  active: string;
  onChoose: (companyId: string) => void;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${words}. ${t("connect.changeWorkspace")}`}
        className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-md text-left text-[15px] text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 truncate">{words}</span>
        <ChevronsUpDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {workspaces.map((one) => (
          <DropdownMenuItem key={one.company_id} onSelect={() => onChoose(one.company_id)}>
            <span className="min-w-0 flex-1 truncate">{one.name}</span>
            {one.company_id === active && <Check className="size-4" strokeWidth={1.75} aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
