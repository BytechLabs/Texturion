import { getSupabaseBrowser } from "./browser";

const mfa = () => getSupabaseBrowser().auth.mfa;
type Mfa = ReturnType<typeof mfa>;
type Answered = Extract<Parameters<Mfa["verify"]>[0], { webauthn: unknown }>["webauthn"]["credential_response"];

/** What this person can prove it's them with: the factor to ask for each way. */
export interface SecondFactors {
  passkey?: string;
  code?: string;
  /** They have a passkey, and this browser can't use one. */
  passkeyElsewhere?: boolean;
}

/** A browser without passkeys would show a button that opens nothing. */
export const knowsPasskeys = (): boolean =>
  typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";

export async function secondFactors(): Promise<SecondFactors> {
  const { data, error } = await mfa().listFactors();
  if (error) throw error;
  const passkey = data.webauthn?.[0]?.id;
  return {
    ...(knowsPasskeys() ? { passkey } : { passkeyElsewhere: passkey !== undefined }),
    code: data.totp?.[0]?.id,
  };
}

/**
 * Asks this device for a passkey, to make one or to use one, whichever the server wants
 * from this factor. False when the person closed the browser's window.
 *
 * Not the client's own `mfa.webauthn`: that one replaces what the server asks for with
 * settings meant for security keys.
 */
export async function askForPasskey(factorId: string): Promise<boolean> {
  // The server decides both by itself. The client insists on sending them.
  const site = { rpId: window.location.hostname, rpOrigins: [window.location.origin] };
  const { data: asked, error } = await mfa().challenge({ factorId, webauthn: site });
  if (error) throw error;

  // The client describes a newer version of the browser's own types than TypeScript does.
  const { type, credential_options: options } = asked.webauthn;
  let answer: Credential | null;
  try {
    answer = await (type === "create"
      ? navigator.credentials.create(options as unknown as CredentialCreationOptions)
      : navigator.credentials.get(options as unknown as CredentialRequestOptions));
  } catch (error_) {
    if (error_ instanceof DOMException && error_.name === "NotAllowedError") return false;
    throw error_;
  }
  if (answer === null) return false;

  const { error: refused } = await mfa().verify({
    factorId,
    challengeId: asked.id,
    webauthn: { ...site, type, credential_response: answer as unknown as Answered },
  });
  if (refused) throw refused;
  return true;
}
