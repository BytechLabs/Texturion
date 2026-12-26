"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";

import { cn } from "@/lib/utils";

/**
 * Cloudflare Turnstile widget, for the sign-in screens and the marketing forms.
 * The words come in as `labels`, because a marketing page must not load the
 * app's catalogue.
 *
 * The check runs by itself while somebody fills in the form and takes no room
 * unless Cloudflare needs them to do something. The form's button stays live:
 * pressing it before the check is done waits for the token, so nobody faces a
 * greyed-out button with no reason beside it.
 *
 * The challenge script is loaded here with the explicit render API: no npm
 * dependency, one shared script tag per session.
 */

export interface TurnstileHandle {
  /** The token for one attempt, once the check passes. Null when it could not
   *  pass. Tokens are single-use. */
  takeToken: () => Promise<string | null>;
  /** Runs the check again, after a refused attempt spent the last token. */
  reset: () => void;
}

type CheckStatus = "checking" | "needs_visitor" | "passed" | "failed";

export interface CaptchaLabels {
  aria: string;
  running: string;
  needsYou: string;
  /** Left out by a form that says it with its other failures. */
  failed?: string;
}

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance: "interaction-only";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => boolean;
      "before-interactive-callback": () => void;
      "after-interactive-callback": () => void;
      "unsupported-callback": () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** How long a pressed button waits on a silent check before saying so. */
const STALLED_AFTER_MS = 20_000;

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// One script tag per session, shared across auth pages (client-side nav keeps
// this module alive). Reset on failure so a remount can retry the load.
let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      scriptPromise = null;
      reject(new Error("Failed to load the Turnstile script."));
    });
    document.head.append(script);
  });
  return scriptPromise;
}

export function CaptchaCheck({
  siteKey,
  action,
  labels,
  onToken,
  ref,
}: {
  siteKey: string;
  /** Names the form, for a server that checks where a token was made. */
  action?: string;
  labels: CaptchaLabels;
  /** For a page with no form of its own, which passes each token straight on. */
  onToken?: (token: string) => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const [status, setStatus] = useState<CheckStatus>("checking");
  const [waiting, setWaiting] = useState(false);
  /** A new number draws a new widget. */
  const [run, setRun] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<string | null>(null);
  const waiterRef = useRef<((token: string | null) => void) | null>(null);

  // Track the latest callback without re-rendering the widget when the parent
  // re-renders with a new function identity.
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  });

  /** Answers a waiting button, if there is one. */
  const answer = useCallback((token: string | null) => {
    const waiter = waiterRef.current;
    waiterRef.current = null;
    setWaiting(false);
    waiter?.(token);
    return waiter !== null;
  }, []);

  const pass = useCallback(
    (token: string) => {
      setStatus("passed");
      onTokenRef.current?.(token);
      if (!answer(token)) tokenRef.current = token;
    },
    [answer],
  );

  const fail = useCallback(() => {
    tokenRef.current = null;
    setStatus("failed");
    answer(null);
  }, [answer]);

  const restart = () => {
    tokenRef.current = null;
    setStatus("checking");
    setRun((previous) => previous + 1);
  };

  useImperativeHandle(ref, () => ({
    takeToken() {
      const token = tokenRef.current;
      if (token !== null) {
        tokenRef.current = null;
        return Promise.resolve(token);
      }
      if (status === "failed") restart();
      setWaiting(true);
      return new Promise((resolve) => {
        waiterRef.current = resolve;
      });
    },
    reset: restart,
  }));

  useEffect(() => {
    let cancelled = false;
    let widgetId: string | null = null;
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          ...(action === undefined ? {} : { action }),
          appearance: "interaction-only",
          callback: pass,
          // Turnstile replaces an expired token by itself.
          "expired-callback": () => {
            tokenRef.current = null;
            setStatus("checking");
          },
          // It also retries by itself, so a later pass clears the message.
          "error-callback": () => {
            fail();
            return true;
          },
          "before-interactive-callback": () => setStatus("needs_visitor"),
          "after-interactive-callback": () => setStatus("checking"),
          "unsupported-callback": fail,
        });
      })
      .catch(() => {
        // Script blocked or offline.
        if (!cancelled) fail();
      });
    return () => {
      cancelled = true;
      if (widgetId !== null) window.turnstile?.remove(widgetId);
    };
  }, [siteKey, action, run, pass, fail]);

  useEffect(() => {
    if (!waiting || status !== "checking") return;
    const timer = window.setTimeout(fail, STALLED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, status, fail]);

  useEffect(() => () => { answer(null); }, [answer]);

  const needsVisitor = status === "needs_visitor";
  const failure = status === "failed" ? labels.failed : undefined;
  const silent = !needsVisitor && !waiting && failure === undefined;
  return (
    // Out of the form's flow while it has nothing to show, so the form's
    // spacing leaves no gap where the check is running.
    <div data-slot="turnstile" className={cn("space-y-2", silent && "absolute")}>
      {/* Named as a group so the injected challenge iframe has context in the
          accessibility tree. 65px is the widget's own height. */}
      <div
        ref={containerRef}
        role="group"
        aria-label={labels.aria}
        className={cn(needsVisitor && "min-h-[65px]")}
      />
      {(needsVisitor || (waiting && status === "checking")) && (
        <p role="status" className="text-sm text-muted-foreground">
          {needsVisitor ? labels.needsYou : labels.running}
        </p>
      )}
      {failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
