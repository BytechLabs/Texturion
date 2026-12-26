"use client";

import { useState } from "react";

import {
  LastUsedBadge,
  useLastUsedMethod,
} from "@/components/auth/last-used-badge";
import { Button } from "@/components/ui/button";
import { GoogleMark } from "@/components/ui/google-mark";
import { useT } from "@/i18n/provider";
import { authErrorMessage } from "@/lib/auth/messages";
import { oauthRedirectTo } from '@/lib/auth/oauth';
import type { OAuthProvider } from '@/lib/auth/oauth';
import { rememberSignInMethod } from "@/lib/auth/last-used";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/**
 * "Continue with Google" (D18 / APP-FEATURES-V2 §1.1, §1.3, §1.7).
 * Stone-outlined, Google mark, full-width, stacked ABOVE the email form so the
 * one petrol element on the screen stays the primary email submit / "Continue"
 * action (accent budget — APP-UI-ELEVATION).
 *
 * Runs supabase.auth.signInWithOAuth (PKCE), sending the provider to
 * /auth/callback?next=… on this origin. On the redirect back, the callback
 * Route Handler exchanges the code and routes on membership (existing company →
 * /inbox; no company → onboarding — never auto-creates a company).
 *
 * Google is the only SSO provider offered. Its Google Cloud OAuth Web client
 * (client id + secret) is a Supabase-dashboard config item, not shipped here —
 * see lib/auth/oauth.ts.
 */
export function OAuthButtons({
  next,
  onStart,
}: {
  next?: string | null;
  onStart?: (provider: OAuthProvider) => void;
}) {
  const t = useT();
  const [pending, setPending] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastUsed = useLastUsedMethod();

  async function signIn(provider: OAuthProvider) {
    setError(null);
    setPending(provider);
    onStart?.(provider);
    // Recorded before the redirect: signInWithOAuth navigates away on success,
    // so there is no "after" on this page to record it in. A failed attempt
    // rewrites nothing that matters — the hint names a method, not an outcome.
    rememberSignInMethod("google");
    // signInWithOAuth navigates away on success; on failure it returns an
    // error and we stay on the page.
    const { error: oauthError } = await getSupabaseBrowser().auth.signInWithOAuth(
      {
        provider,
        options: { redirectTo: oauthRedirectTo(window.location.origin, next) },
      },
    );
    if (oauthError) {
      setError(authErrorMessage(oauthError, t));
      setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2">
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={pending !== null}
          onClick={() => void signIn("google")}
        >
          <GoogleMark />
          {pending === "google"
            ? t("onboarding.openingGoogle")
            : t("onboarding.continueWithGoogle")}
          {lastUsed === "google" && <LastUsedBadge className="ml-auto" />}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {/* Divider — quiet stone rule with a centered label (§1.7 calm). */}
      <div className="flex items-center gap-3 py-1">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span className="text-xs text-muted-foreground">
          {t("onboarding.or")}
        </span>
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>
    </div>
  );
}
