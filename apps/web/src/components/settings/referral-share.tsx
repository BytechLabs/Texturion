"use client";

import {
  REFERRAL_SHARE_ACTION,
  REFERRAL_SHARE_COPY,
  referralShareText,
} from "@loonext/shared";
import { Copy, Share2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { sayWith, useT } from "@/i18n/provider";

const neverChanges = () => () => undefined;

function useCanShare(): boolean {
  return useSyncExternalStore(
    neverChanges,
    () => typeof navigator.share === "function",
    () => false,
  );
}

/**
 * #288 — the buttons that pass the referral link on.
 *
 * The share sheet is the OS's: it opens the message in the owner's own app, on
 * their own number, where they can edit it and pick who gets it. We never send
 * anything and never learn who it went to, which is why this isn't the mass
 * texting D4 and D11 exclude.
 *
 * On the For you ask (`ask`) there is one main button, because "Not now" stands
 * beside it. A browser without a share sheet copies the link instead.
 */
export function ReferralShare({
  link,
  code,
  ask = false,
  onShared,
}: {
  link: string | null;
  code: string;
  ask?: boolean;
  onShared?: () => void;
}) {
  const t = useT();
  const say = sayWith(t);
  const canShare = useCanShare();
  const message = referralShareText(link, code, t);
  const look = ask ? ({ size: "sm" } as const) : ({ variant: "outline" } as const);

  const share = async () => {
    try {
      await navigator.share({ text: message });
    } catch {
      // The browser rejects when the sheet is closed without sharing.
      return;
    }
    onShared?.();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link ?? message);
    } catch {
      toast.error(t("thread.copyFailed"));
      return;
    }
    toast.success(t("recordMenu.linkCopied"));
    onShared?.();
  };

  return (
    <>
      {canShare && (
        <Button {...look} onClick={() => void share()}>
          <Share2 strokeWidth={1.75} aria-hidden />
          {say(REFERRAL_SHARE_ACTION)}
        </Button>
      )}
      {!(ask && canShare) && (
        <Button {...look} onClick={() => void copy()}>
          <Copy strokeWidth={1.75} aria-hidden />
          {say(REFERRAL_SHARE_COPY)}
        </Button>
      )}
    </>
  );
}
