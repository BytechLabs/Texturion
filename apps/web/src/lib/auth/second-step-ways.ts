import type { MessageKey } from "@/i18n/translate";

export type SecondStepWay = "passkey" | "code" | "recovery";

/** What the link to another way says, for somebody who is at this one. */
export function wayTo(other: SecondStepWay, from: SecondStepWay): MessageKey {
  if (other === "passkey") return "onboarding.mfaUsePasskey";
  if (other === "code") return from === "passkey" ? "onboarding.mfaUseCode" : "onboarding.mfaHaveAuthenticator";
  return from === "passkey" ? "onboarding.mfaRecoveryTitle" : "onboarding.mfaNoAuthenticator";
}
