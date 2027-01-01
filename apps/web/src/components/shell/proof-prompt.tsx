"use client";

import { HANDOVER_CODE_DESTINATION, HANDOVER_RESENT_SECONDS } from "@loonext/shared";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { useT } from "@/i18n/provider";
import { apiFetch } from "@/lib/api/client";
import { answerProof, currentProofDemand, mountProofPrompt, watchProofDemand } from "@/lib/api/proof";
import type { ProofDemand } from "@/lib/api/proof";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import { proveFactor } from "@/lib/supabase/prove-factor";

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
  const [isRecovering, setIsRecovering] = useState(false);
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

  async function confirm(typed: string) {
    const code = typed.trim();
    setIsBusy(true);
    setIsRejected(false);
    try {
      await (HANDOVER_CODE_DESTINATION[kind] === "supabase"
        ? proveFactor(code)
        : apiFetch("/v1/company/ownership/confirm", {
            method: "POST", companyId, body: { action, code },
          }));
      answerProof(true);
    } catch {
      setIsRejected(true);
      setIsResent(false);
    } finally {
      setIsBusy(false);
    }
  }

  async function resend() {
    setIsRejected(false);
    setIsBusy(true);
    setIsResent(await sendCode());
    setIsBusy(false);
  }

  const cancel = () => answerProof(t("misc.codeNotEntered"));

  if (isRecovering) {
    return (
      <RecoveryCodeDialog
        // Two-factor is off now, so the request that goes out again asks for the emailed code.
        onRecovered={() => answerProof(true)}
        onBack={() => setIsRecovering(false)}
        onCancel={cancel}
      />
    );
  }

  return (
    <HandoverConfirmDialog
      kind={kind}
      pending={isBusy}
      rejected={isRejected}
      resent={isResent}
      deletes={action === "delete_records"}
      email={email}
      onNoAuthenticator={() => setIsRecovering(true)}
      onConfirm={(code) => void confirm(code)}
      onResend={() => void resend()}
      onCancel={cancel}
    />
  );
}
