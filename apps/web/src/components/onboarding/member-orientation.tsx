"use client";

import { shouldShowOrientation } from "@loonext/shared";
import { BellRing, Inbox, NotebookPen, Phone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import {
  useJoiningNote,
  useMarkOriented,
  useMemberFirsts,
} from "@/lib/api/me-company";
import type { JoiningNote } from "@/lib/api/me-company";
import { useActiveCompany } from "@/lib/company/provider";
import { usePushSubscription } from "@/lib/push/use-push-subscription";

/**
 * The one screen somebody new to a crew sees, once: what whoever added them
 * wrote, three things that differ from texting off their own phone, and the
 * offer to turn on notifications (D208). The two phones show the same.
 */
export function MemberOrientation() {
  const { role, membership } = useActiveCompany();
  // Asked only for a role that could ever see this, so nobody else pays for it.
  const firsts = useMemberFirsts(shouldShowOrientation(role, false));
  const showing = shouldShowOrientation(role, firsts.data?.oriented);
  const joining = useJoiningNote(showing);
  const markOriented = useMarkOriented();
  const [closed, setClosed] = useState(false);

  if (closed || !showing) return null;

  function finish() {
    // Closed before it is saved: a failed save only shows this once more.
    setClosed(true);
    markOriented.mutate();
  }

  return (
    <Welcome workspace={membership.name} joining={joining.data} onDone={finish} />
  );
}

function Welcome({
  workspace,
  joining,
  onDone,
}: {
  workspace: string;
  joining: JoiningNote | undefined;
  onDone: () => void;
}) {
  const t = useT();
  const push = usePushSubscription();
  const askable =
    push.supported && push.permission === "default" && !push.subscribed;

  async function enable() {
    // Whatever they answer the browser, they are not asked again here.
    await push.subscribe().catch(() => {});
    onDone();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="gap-5 sm:max-w-md" aria-describedby={undefined}>
        <DialogTitle className="pr-8 text-xl leading-tight">
          {t("onboarding.orientationTitle", { workspace })}
        </DialogTitle>
        {joining?.note && <Quote note={joining.note} from={joining.from} />}
        <ul className="space-y-3">
          <Fact icon={Inbox}>{t("onboarding.orientationInbox")}</Fact>
          <Fact icon={Phone}>{t("onboarding.orientationNumber")}</Fact>
          <Fact icon={NotebookPen}>{t("onboarding.orientationNotes")}</Fact>
          {askable && (
            <Fact icon={BellRing}>{t("onboarding.orientationNotifications")}</Fact>
          )}
        </ul>
        <DialogFooter>
          {askable ? (
            <>
              <Button variant="outline" onClick={onDone}>
                {t("onboarding.notNow")}
              </Button>
              <Button onClick={() => { void enable(); }} disabled={push.pending}>
                {push.pending
                  ? t("onboarding.turningOn")
                  : t("onboarding.turnOnNotifications")}
              </Button>
            </>
          ) : (
            <Button onClick={onDone}>{t("onboarding.startWorking")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <li className="flex gap-3">
      <Icon
        className="mt-0.5 size-5 shrink-0 text-muted-foreground"
        strokeWidth={1.75}
        aria-hidden
      />
      {children}
    </li>
  );
}

/** Signed the way the invite email signs the same note. */
function Quote({ note, from }: { note: string; from: string | null }) {
  const t = useT();
  return (
    <figure className="space-y-1">
      <figcaption className="text-sm text-muted-foreground">
        {from
          ? t("onboarding.saysAttribution", { name: from })
          : t("onboarding.theySaid")}
      </figcaption>
      {/* The dialog itself doesn't scroll, so a long note scrolls inside it. */}
      <blockquote className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words">
        “{note}”
      </blockquote>
    </figure>
  );
}
