"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

import { CodeInput } from "@/components/auth/code-input";
import { MfaChallenge } from "@/components/auth/mfa-challenge";
import { Button } from "@/components/ui/button";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/error";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { useSession } from "@/lib/auth/use-session-ready";

export interface RecoveryLink {
  kind: "object" | "email" | "colleague";
  email: string;
  company_name: string;
  person: string | null;
  used: boolean;
  objected: boolean;
  given_back: boolean;
  locked: boolean;
  second_step: boolean;
}

const CODE_LENGTH = 6;

/**
 * The pages behind the emails about giving a workspace back (D337): objecting, showing that
 * an address is still yours, and a colleague's word. Opening one changes nothing, because
 * mail programs open links by themselves. A press does.
 */
export function RecoveryPage({ token, link }: { token: string; link: RecoveryLink | null | "down" }) {
  const t = useT();
  const [view, setView] = useState(link === "down" ? null : link);
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");

  if (link === "down") {
    return (
      <Message title={t("recovery.downTitle")} detail={t("recovery.downDetail")}>
        <Button className="w-full" onClick={() => { globalThis.location.reload(); }}>
          {t("common.retry")}
        </Button>
      </Message>
    );
  }
  const isNews = view !== link;
  if (!view) {
    return <Message title={t("recovery.oldTitle")} detail={t("recovery.oldDetail")} isNews={isNews} />;
  }
  const { company_name: business, person } = view;
  if (view.objected) {
    return (
      <Message
        title={t(view.locked ? "recovery.lockedAgainTitle" : "recovery.objectedTitle", { business })}
        detail={t(view.locked ? "recovery.lockedAgainDetail" : "recovery.objectedDetail", { business })}
        isNews={isNews}
      />
    );
  }
  if (view.kind === "email" && view.second_step) {
    return (
      <Message title={t("recovery.codeTitle")} detail={t("recovery.codeDetail", { business })} isNews={isNews}>
        <OldCode token={token} onDone={() => setView({ ...view, second_step: false })} />
      </Message>
    );
  }
  if (view.kind === "email" && view.used) {
    return (
      <Message
        title={t("recovery.emailDoneTitle", { email: view.email })}
        detail={t("recovery.emailDoneDetail", { business })}
        isNews={isNews}
      />
    );
  }

  /** What they press without signing in. */
  async function press() {
    setState("sending");
    try {
      const response = await ask(token);
      if (!response.ok && response.status !== 404) throw new Error(`recovery got ${response.status}`);
      setView(response.ok ? ((await response.json()) as RecoveryLink) : null);
      setState("idle");
    } catch {
      setState("failed");
    }
  }
  const error = state === "failed" ? t("recovery.failed") : null;

  if (view.kind === "colleague" && view.used) {
    return (
      <Message
        title={person ? t("recovery.vouchedTitle", { person }) : t("recovery.vouchedNoName")}
        detail={t("recovery.vouchedDetail", { business })}
        error={error}
        isNews={isNews}
      >
        <Button variant="outline" className="w-full" disabled={state === "sending"} onClick={() => { void press(); }}>
          {t("recovery.takeBack")}
        </Button>
      </Message>
    );
  }
  if (view.kind === "colleague") {
    return (
      <Colleague
        token={token}
        person={person}
        error={error}
        isSending={state === "sending"}
        onNo={() => { void press(); }}
        onYes={() => setView({ ...view, used: true })}
      />
    );
  }
  let [title, detail, label] = [
    t("recovery.objectTitle", { business }), t("recovery.objectDetail"), t("recovery.object"),
  ];
  if (view.kind === "email") {
    [title, detail, label] = [
      t("recovery.emailTitle", { email: view.email }), t("recovery.emailDetail", { business }), t("recovery.email"),
    ];
  } else if (view.given_back) {
    [title, detail, label] = [
      t("recovery.lockTitle", { business }), t("recovery.lockDetail"), t("recovery.lock"),
    ];
  }
  return (
    <Message title={title} detail={detail} error={error}>
      <Button className="w-full" disabled={state === "sending"} onClick={() => { void press(); }}>
        {label}
      </Button>
    </Message>
  );
}

function Message({
  title,
  detail,
  error = null,
  isNews = false,
  children,
}: {
  title: string;
  detail: string;
  error?: string | null;
  /** It took the place of what was just pressed, so a screen reader starts here. */
  isNews?: boolean;
  children?: React.ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (isNews) heading.current?.focus();
  }, [isNews, title]);
  return (
    <div className="space-y-4">
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight break-words outline-none">
        {title}
      </h1>
      <p className="text-sm text-muted-foreground">{detail}</p>
      {children}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ask(token: string, path = "", body?: object): Promise<Response> {
  const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  return fetch(`${base}/recovery/${encodeURIComponent(token)}${path}`, {
    method: "POST",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}

/** The code of the authenticator app they had before. */
function OldCode({ token, onDone }: { token: string; onDone: () => void }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "wrong" | "failed">("idle");

  async function prove(digits: string) {
    setState("sending");
    try {
      const { ok, status } = await ask(token, "/code", { code: digits });
      if (ok) onDone();
      else setState(status === 409 ? "wrong" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="space-y-4">
      <CodeInput
        label={t("onboarding.sixDigitCode")}
        length={CODE_LENGTH}
        value={code}
        onValueChange={(digits) => {
          setCode(digits);
          setState("idle");
        }}
        onComplete={(digits) => { void prove(digits); }}
        invalid={state === "wrong"}
        disabled={state === "sending"}
      />
      {(state === "wrong" || state === "failed") && (
        <p role="alert" className="text-sm text-destructive">
          {t(state === "wrong" ? "recovery.codeWrong" : "recovery.failed")}
        </p>
      )}
      <Button variant="ghost" className="w-full" disabled={state === "sending"} onClick={onDone}>
        {t("recovery.noCode")}
      </Button>
    </div>
  );
}

/** A yes lets somebody in, so it counts only from the person we wrote to, signed in. */
function Colleague({
  token,
  person,
  error,
  isSending,
  onNo,
  onYes,
}: {
  token: string;
  person: string | null;
  error: string | null;
  isSending: boolean;
  onNo: () => void;
  onYes: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const session = useSession();
  const [isSayingYes, setIsSayingYes] = useState(false);
  const [refusal, setRefusal] = useState<Error | null>(null);
  const code = refusal instanceof ApiError ? refusal.code : null;
  const login = `/login?next=${encodeURIComponent(`/recovery/${token}`)}`;

  async function sayYes() {
    setIsSayingYes(true);
    setRefusal(null);
    try {
      await apiFetch("/v1/recovery/vouch", { method: "POST", body: { token } });
      onYes();
    } catch (error_) {
      setRefusal(error_ as Error);
    } finally {
      setIsSayingYes(false);
    }
  }

  if (code === "mfa_challenge_required") return <MfaChallenge onVerified={() => { void sayYes(); }} />;

  let yes = (
    <Button
      disabled={session.state !== "ready" || isSayingYes || isSending}
      onClick={() => { void sayYes(); }}
    >
      {t("recovery.yes")}
    </Button>
  );
  if (session.state === "signed-out") {
    yes = (
      <Button asChild>
        <Link href={login}>{t("recovery.signIn")}</Link>
      </Button>
    );
  } else if (code === "forbidden") {
    yes = (
      <Button onClick={() => { void endSessionOnThisDevice(null).then(() => router.push(login)); }}>
        {t("onboarding.useDifferentAccount")}
      </Button>
    );
  }
  let problem = error;
  if (refusal) problem = code === null ? t("recovery.failed") : refusal.message;
  return (
    <Message
      title={person ? t("recovery.colleagueTitle", { person }) : t("recovery.colleagueNoName")}
      detail={t("recovery.colleagueDetail")}
      error={problem}
    >
      <div className="flex flex-col gap-3">
        {yes}
        <Button variant="outline" disabled={isSayingYes || isSending} onClick={onNo}>
          {t("recovery.no")}
        </Button>
      </div>
    </Message>
  );
}
