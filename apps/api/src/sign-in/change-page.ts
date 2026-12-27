import type { Context } from "hono";

import type { AppEnv } from "../context";
import { escapeHtml } from "../email/html";
import { getEnv } from "../env";

/** Before the button, after one address of the two, after both, and when the link is over. */
type Step = "ask" | "half" | "changed" | "expired";

/** Stands in the words for the new address. */
const ADDRESS = "{email}";

const WORDS: Record<"en" | "fr-CA", Record<Step, [title: string, line: string]>> = {
  en: {
    ask: ["Change your email?", `You will sign in to Loonext with ${ADDRESS}.`],
    half: ["Not changed yet", "Now open the email we sent to your other address and confirm there too."],
    changed: ["Your email is changed", "Sign in with your new address from now on."],
    expired: ["This link no longer works", "You can ask for a new one under Account in Settings."],
  },
  "fr-CA": {
    ask: ["Changer votre adresse courriel?", `Vous vous connecterez à Loonext avec ${ADDRESS}.`],
    half: ["Pas encore changée", "Ouvrez maintenant le courriel envoyé à votre autre adresse et confirmez-y aussi le changement."],
    changed: ["Votre adresse courriel a été changée", "Connectez-vous désormais avec votre nouvelle adresse."],
    expired: ["Ce lien n’est plus valide", "Vous pouvez en demander un autre dans Réglages, sous Compte."],
  },
};

const BUTTON = {
  en: { ask: "Change my email", open: "Open Loonext" },
  "fr-CA": { ask: "Changer mon adresse", open: "Ouvrir Loonext" },
};

/** The page behind the link in an address change email. */
export function emailChangePage(
  c: Context<AppEnv>,
  now: { step: "ask"; token: string; email: string } | { step: Exclude<Step, "ask"> },
): Response | Promise<Response> {
  const isFrench = c.req.header("Accept-Language")?.trim().toLowerCase().startsWith("fr") === true;
  const locale = isFrench ? "fr-CA" : "en";
  const [title, line] = WORDS[locale][now.step];
  let button = "";
  let words = line;
  if (now.step === "ask") {
    words = line.replace(ADDRESS, () => `<strong>${escapeHtml(now.email)}</strong>`);
    // The token is one of ours: letters, digits, - and _.
    button = `<form method="post" action="/auth/v1/verify/email-change">
<input type="hidden" name="token_hash" value="${now.token}">
<button>${BUTTON[locale].ask}</button>
</form>`;
  } else if (now.step !== "half") {
    button = `<a href="${getEnv(c.env).APP_ORIGIN}/settings/account">${BUTTON[locale].open}</a>`;
  }
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  return c.html(`<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root { color-scheme: light dark; }
body { box-sizing: border-box; max-width: 26rem; min-height: 90vh; margin: 0 auto; padding: 1.5rem; display: flex; flex-direction: column; justify-content: center; font: 1rem/1.5 system-ui, sans-serif; background: light-dark(#fdfdf9, #16180f); color: light-dark(#191b14, #edeee4); }
h1 { margin: 0 0 0.5rem; font-size: 1.375rem; line-height: 1.3; text-wrap: balance; }
p { margin: 0 0 1.5rem; overflow-wrap: anywhere; text-wrap: pretty; }
a, button { display: block; box-sizing: border-box; width: 100%; min-height: 3rem; padding: 0.75rem 1.5rem; border: 0; border-radius: 0.625rem; font: 600 1rem/1.5 system-ui, sans-serif; text-align: center; text-decoration: none; cursor: pointer; background: light-dark(#3a430f, #c3d67c); color: light-dark(#fff, #16180f); }
:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${words}</p>
${button}
</main>
</body>
</html>`, now.step === "expired" ? 410 : 200);
}
