"use client";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Translate } from "@/i18n/provider";
import { useT } from "@/i18n/provider";

/** Copies an invite link and says so. False when the browser wouldn't. */
export async function copyInviteLink(link: string, t: Translate): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    return false;
  }
  toast.success(t("appShell.teamInviteLinkCopied"));
  return true;
}

/** The link itself, for a browser that wouldn't copy it. Nothing can read it back later. */
export function LinkToCopy({ link, onCopied }: { link: string; onCopied: () => void }) {
  const t = useT();
  const copy = async () => {
    if (await copyInviteLink(link, t)) onCopied();
    else toast.error(t("appShell.teamInviteLinkCopyFailed"));
  };
  return (
    <>
      <Input
        readOnly
        value={link}
        aria-label={t("appShell.teamLinkInvite")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <DialogFooter>
        <Button type="button" onClick={() => void copy()}>
          {t("appShell.teamCopyLink")}
        </Button>
      </DialogFooter>
    </>
  );
}
