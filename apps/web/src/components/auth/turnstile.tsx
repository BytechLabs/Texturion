"use client";

import type { Ref } from "react";

import { CaptchaCheck } from "@/components/captcha/captcha-check";
import type { TurnstileHandle } from "@/components/captcha/captcha-check";
import { useT } from "@/i18n/provider";

export type { TurnstileHandle } from "@/components/captcha/captcha-check";

/**
 * The captcha on the auth screens (SPEC §10 front door), rendered only when
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY is configured. Supabase Auth verifies the
 * token server-side, so no attempt is sent without one.
 */
export function Turnstile(props: {
  siteKey: string;
  onToken?: (token: string) => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const t = useT();
  return (
    <CaptchaCheck
      {...props}
      labels={{
        aria: t("onboarding.securityCheckAria"),
        running: t("onboarding.securityCheckRunning"),
        needsYou: t("onboarding.securityCheckNeedsYou"),
        failed: t("onboarding.securityCheckFailed"),
      }}
    />
  );
}
