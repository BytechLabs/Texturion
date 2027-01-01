"use client";

import { HANDOVER_CONFIRM_FIELD, HANDOVER_CONFIRM_REJECTED, HANDOVER_CONFIRM_RESEND, HANDOVER_CONFIRM_RESENT, HANDOVER_CONFIRM_SUBMIT, HANDOVER_CONFIRM_SUBMITTING, HANDOVER_CONFIRM_TITLE, HANDOVER_CONFIRM_WHERE, isHandoverCode } from '@loonext/shared';
import type { HandoverConfirmationKind } from '@loonext/shared';
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sayWith, useT } from "@/i18n/provider";

/**
 * #537 — the confirmation in front of a handover.
 *
 * ## Evaluation
 *
 * The server now refuses to move a business without proof it is really the owner
 * asking. Three demands answer that — use your authenticator, prove your factor
 * again because the last time was too long ago (#581/#7), or enter the code emailed
 * to the account — and without this dialog the refusal was a dead end: the action
 * failed with a message about a code nobody could enter.
 *
 * All three collect the same thing here, and there is deliberately no branch for the
 * third: the person opens the same app and reads the same six digits, so a second
 * phrasing for the identical physical act would read as a different demand. What
 * differs is where the digits GO, which is `useActionConfirmation`'s business — for
 * `reprove` they are proved against Supabase in the browser and the action is
 * retried with none. This component never needs to know which.
 *
 * ## What binds it
 *
 * *Zen of Clarity* — one field and one sentence. The sentence differs by mechanism,
 * because "enter your code" is useless to somebody who does not know which code,
 * and the two live in completely different places.
 *
 * *Smart Defaults* — the field is focused on open and accepts a pasted code with
 * the whitespace an email carries. Nobody should have to clean up a copy-paste to
 * confirm a handover.
 *
 * *Ethical Friction, deliberately* — this is the friction, and it belongs here.
 * Everything about the dialog is therefore about making the legitimate path fast
 * rather than making it feel weighty: no typed confirmation, no second checkbox,
 * no countdown.
 *
 * Resend appears only on the email path. There is nothing to resend to somebody
 * using an authenticator — the app generates the codes — and offering it would
 * imply we could send them one. Same for `reprove`, which is why the test is
 * `kind === "email"` rather than a list of the kinds that do not get it.
 */
export function HandoverConfirmDialog({
  kind,
  pending,
  rejected,
  resent = false,
  deletes = false,
  email = null,
  onNoAuthenticator,
  onConfirm,
  onResend,
  onCancel,
}: {
  /** Which prompt the server asked for, or null when nothing is being confirmed. */
  kind: HandoverConfirmationKind | null;
  pending: boolean;
  /** True after a code came back refused, so the copy can say so once. */
  rejected: boolean;
  /** A new code has just gone out. */
  resent?: boolean;
  /** What the right code does is delete, so the button says that. */
  deletes?: boolean;
  /** Where the code was emailed, when that is known here. */
  email?: string | null;
  /** The way on for somebody without their authenticator. */
  onNoAuthenticator?: () => void;
  onConfirm: (code: string) => void;
  onResend: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  // #228: the shared handover copy names catalogue keys, so this dialog says
  // them in the reader's language.
  const say = sayWith(t);
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);

  // Cleared whenever the dialog opens for a new demand. Without this, a second
  // attempt starts pre-filled with the digits that were just refused — which
  // reads as though the app is retrying by itself.
  useEffect(() => {
    if (kind !== null) setCode("");
  }, [kind]);

  // And cleared when a code comes back refused, which is the case the sentence above
  // was actually written for and did not cover: a refusal does not change the KIND, so
  // nothing re-ran and the rejected digits sat there with Confirm still lit. An
  // authenticator code has rotated by then, so pressing it again was guaranteed to fail
  // — and on the emailed path it spent another of the five attempts doing so.
  useEffect(() => {
    if (!rejected || pending) return;
    setCode("");
    field.current?.focus();
  }, [rejected, pending]);

  // The next thing typed is the new code.
  useEffect(() => {
    if (resent) field.current?.focus();
  }, [resent]);

  const valid = isHandoverCode(code);

  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm" asksForProof>
        <DialogHeader>
          <DialogTitle>{kind && say(HANDOVER_CONFIRM_TITLE[kind])}</DialogTitle>
          <DialogDescription>
            {kind === "email" && email
              ? t("domain.handoverWhereEmailTo", { email })
              : kind && say(HANDOVER_CONFIRM_WHERE[kind])}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="handover-code">{say(HANDOVER_CONFIRM_FIELD)}</Label>
          <Input
            id="handover-code"
            ref={field}
            // `text` with a numeric keypad rather than `number`: a number input
            // strips leading zeros, and a code beginning 0 is one in ten.
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- The confirmation dialog opens in response to an action.
            autoFocus
            maxLength={7}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && valid && !pending) onConfirm(code);
            }}
          />
          {rejected && (
            <p role="status" className="text-[12.5px] text-app-clay">
              {say(HANDOVER_CONFIRM_REJECTED)}
            </p>
          )}
          {kind === "email" ? (
            <InsteadLink onClick={onResend} disabled={pending || resent}>
              {say(resent ? HANDOVER_CONFIRM_RESENT : HANDOVER_CONFIRM_RESEND)}
            </InsteadLink>
          ) : (
            onNoAuthenticator && (
              <InsteadLink onClick={onNoAuthenticator} disabled={pending}>
                {t("onboarding.mfaNoAuthenticator")}
              </InsteadLink>
            )
          )}
        </div>

        <DialogFooter>
          <Button
            variant={deletes ? "destructive" : "default"}
            disabled={!valid || pending}
            onClick={() => onConfirm(code)}
          >
            {deletes
              ? t("common.delete")
              : say(pending ? HANDOVER_CONFIRM_SUBMITTING : HANDOVER_CONFIRM_SUBMIT)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Under the field: for somebody who can't type the code yet. */
export function InsteadLink({
  children, onClick, disabled,
}: { children: React.ReactNode; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      className="block py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:no-underline"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
