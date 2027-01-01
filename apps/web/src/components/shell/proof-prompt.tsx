"use client";

import { HANDOVER_CODE_DESTINATION, HANDOVER_RESENT_SECONDS } from "@loonext/shared";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/translate";
import { apiFetch } from "@/lib/api/client";
import { answerProof, currentProofDemand, mountProofPrompt, watchProofDemand } from "@/lib/api/proof";
import type { ProofDemand } from "@/lib/api/proof";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import { proveFactor } from "@/lib/supabase/prove-factor";
import { askForPasskey } from "@/lib/supabase/second-factor";

import { RecoveryCodeDialog } from "./recovery-code-dialog";

/** Asks for the code the server wants before something that matters. One for the whole app. */
export function ProofPrompt() {
  const demand = useSyncExternalStore(watchProofDemand, currentProofDemand, () => null);
  useEffect(mountProofPrompt, []);
  return demand && <Prompt demand={demand} />;
}

function Prompt({ demand }: { demand: ProofDemand }) {
  const t = useT();
  const [isBusy, setIsBusy] = useState(false);
  const [isRejected, setIsRejected] = useState(false);
  const [isResent, setIsResent] = useState(false);
  /** Set while they use a recovery code: what the link back to the question says. */
  const [backWords, setBackWords] = useState<MessageKey | null>(null);
  const [email, setEmail] = useState<string>();
  const { kind, action, companyId } = demand;

  const sendCode = useCallback(async () => {
    try {
      await apiFetch("/v1/company/ownership/confirm-code", {
        method: "POST", companyId, body: { action },
      });
      return true;
    } catch {
      // The prompt stays, with "Send a new code" on it.
      return false;
    }
  }, [action, companyId]);

  useEffect(() => {
    if (kind !== "email") return;
    void sendCode();
    void getSupabaseBrowser().auth.getSession().then(({ data }) => setEmail(data.session?.user.email));
  }, [kind, sendCode]);

  useEffect(() => {
    if (!isResent) return;
    const timer = setTimeout(() => setIsResent(false), HANDOVER_RESENT_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [isResent]);

  /** [prove] is false when they closed the browser's own window. */
  async function answerWith(prove: () => Promise<boolean>) {
    setIsBusy(true);
    setIsRejected(false);
    try {
      if (await prove()) answerProof(true);
      else setIsRejected(true);
    } catch {
      setIsRejected(true);
      setIsResent(false);
    } finally {
      setIsBusy(false);
    }
  }

  async function check(typed: string) {
    const code = typed.trim();
    await (HANDOVER_CODE_DESTINATION[kind] === "supabase"
      ? proveFactor(code)
      : apiFetch("/v1/company/ownership/confirm", {
          method: "POST", companyId, body: { action, code },
        }));
    return true;
  }

  async function resend() {
    setIsRejected(false);
    setIsBusy(true);
    setIsResent(await sendCode());
    setIsBusy(false);
  }

  const cancel = () => answerProof(t("misc.codeNotEntered"));

  if (backWords) {
    return (
      <RecoveryCodeDialog
        back={backWords}
        // Two-factor is off now, so the request that goes out again asks for the emailed code.
        onRecovered={() => answerProof(true)}
        onBack={() => setBackWords(null)}
        onCancel={cancel}
      />
    );
  }

  return (
    <HandoverConfirmDialog
      gate={{
        kind,
        rejected: isRejected,
        requesting: isBusy,
        handleConfirm: (code) => void answerWith(async () => check(code)),
        handlePasskey: (factorId) => void answerWith(async () => askForPasskey(factorId)),
        handleResend: () => void resend(),
        handleDismiss: cancel,
      }}
      resent={isResent}
      deletes={action === "delete_records"}
      email={email}
      onNoFactor={setBackWords}
    />
  );
}
