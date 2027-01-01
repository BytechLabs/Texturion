import { resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { escapeHtml } from "../email/html";

/** One email about signing in. It has a code to type, a link to open, or both. */
export interface SignInEmail {
  subject: string;
  html: string;
  text: string;
  locale: Locale;
}

interface Copy {
  subject: string;
  title: string;
  body: string;
  note: string;
}

export const localeOf = (person: { user_metadata: Record<string, unknown> }): Locale =>
  resolveLocale(
    typeof person.user_metadata.locale === "string" ? person.user_metadata.locale : null,
    null,
  );

/** The code that finishes a sign-up. */
export function confirmationEmail(locale: Locale, email: string, code: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: `${code} est votre code Loonext`,
        title: "Confirmez votre adresse courriel",
        body: "Entrez ce code là où vous vous êtes inscrit pour terminer la création de votre compte. Il est valide pendant 10 minutes.",
        note: `Ce courriel a été envoyé à ${email}. Si vous n’avez pas créé de compte Loonext, vous pouvez l’ignorer.`,
      }
    : {
        subject: `${code} is your Loonext code`,
        title: "Confirm your email",
        body: "Enter this code where you signed up to finish creating your account. It works for 10 minutes.",
        note: `This email was sent to ${email}. If you did not create a Loonext account, you can ignore this email.`,
      };
  return build(locale, copy, { code });
}

/** The code that lets somebody choose a new password. */
export function recoveryEmail(locale: Locale, email: string, code: string, link: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: "Réinitialisez votre mot de passe Loonext",
        title: "Réinitialisez votre mot de passe",
        body: "Entrez ce code dans Loonext pour choisir un nouveau mot de passe. Il est valide pendant 10 minutes.",
        note: `Ce courriel a été envoyé à ${email}. Si vous n’avez pas demandé de réinitialisation, vous pouvez l’ignorer. Votre mot de passe ne changera que lorsque vous en aurez choisi un nouveau.`,
      }
    : {
        subject: "Reset your Loonext password",
        title: "Reset your password",
        body: "Enter this code in Loonext to choose a new password. It works for 10 minutes.",
        note: `This email was sent to ${email}. If you did not request a password reset, you can ignore this email. Your password will not change until you set a new one.`,
      };
  const [before, words] = locale === "fr-CA"
    ? ["Vous pouvez aussi", "le choisir dans votre navigateur"]
    : ["You can also", "choose it in your browser"];
  return build(locale, copy, { code, link, before, words });
}

/** The code asked for before a signed-in person changes their password. */
export function passwordCodeEmail(locale: Locale, email: string, code: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: `${code} est votre code Loonext`,
        title: "Confirmez que c’est bien vous",
        body: "Entrez ce code dans Loonext pour enregistrer votre nouveau mot de passe. Il est valide pendant 10 minutes.",
        note: `Ce courriel a été envoyé à ${email}. Si vous n’essayez pas de changer votre mot de passe, ne communiquez ce code à personne et réinitialisez votre mot de passe.`,
      }
    : {
        subject: `${code} is your Loonext code`,
        title: "Confirm it’s you",
        body: "Enter this code in Loonext to save your new password. It works for 10 minutes.",
        note: `This email was sent to ${email}. If you are not changing your password, do not share this code, and reset your password.`,
      };
  return build(locale, copy, { code });
}

/** Sent to both addresses. The account moves once each of them has said yes. */
export function emailChangeEmail(locale: Locale, from: string, to: string, link: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: "Confirmez votre nouvelle adresse courriel",
        title: "Confirmez votre nouvelle adresse courriel",
        body: `Nous avons reçu une demande de remplacement de l’adresse ${from} par ${to} dans votre compte Loonext. Utilisez le bouton ci-dessous pour confirmer le changement. Il fonctionne pendant 10 minutes.`,
        note: "Si vous n’avez pas demandé ce changement, vous pouvez ignorer ce courriel. L’adresse associée à votre compte restera la même. Si vous craignez pour la sécurité de votre compte, réinitialisez votre mot de passe.",
      }
    : {
        subject: "Confirm your new email",
        title: "Confirm your new email",
        body: `We received a request to change the email on your Loonext account from ${from} to ${to}. Use the button below to confirm this change. It works for 10 minutes.`,
        note: "If you did not request this change, you can ignore this email and the address on your account will not change. If you are concerned about your account, reset your password.",
      };
  return build(locale, copy, {
    link,
    button: locale === "fr-CA" ? "Confirmer le changement d’adresse" : "Confirm email change",
  });
}

/** After the fact, so the owner hears of it if somebody else did it. */
export function passwordChangedEmail(locale: Locale, email: string, origin: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: "Votre mot de passe Loonext a été changé",
        title: "Votre mot de passe a été changé",
        body: "Vos autres appareils ont été déconnectés. Si c’était vous, vous n’avez rien à faire. Sinon, choisissez un nouveau mot de passe maintenant.",
        note: `Ce courriel a été envoyé à ${email}.`,
      }
    : {
        subject: "Your Loonext password was changed",
        title: "Your password was changed",
        body: "Your other devices were signed out. If this was you, there is nothing to do. If it was not, choose a new password now.",
        note: `This email was sent to ${email}.`,
      };
  return build(locale, copy, resetButton(locale, origin));
}

/** Somebody knows the password, and is stopped by the authenticator. */
export function codesTriedEmail(locale: Locale, email: string, origin: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: "Quelqu’un essaie d’accéder à votre compte Loonext",
        title: "Quelqu’un connaît peut-être votre mot de passe",
        body: "Quelqu’un a entré votre mot de passe, puis dix codes d’authentification depuis un nouvel endroit. Si c’était vous, vous n’avez rien à faire. Sinon, choisissez un nouveau mot de passe maintenant.",
        note: `Ce courriel a été envoyé à ${email}.`,
      }
    : {
        subject: "Somebody is trying to get into your Loonext account",
        title: "Somebody may know your password",
        body: "Somebody entered your password and then ten codes for your authenticator app, from a new place. If this was you, there is nothing to do. If it was not, choose a new password now.",
        note: `This email was sent to ${email}.`,
      };
  return build(locale, copy, resetButton(locale, origin));
}

/** After the fact, so the owner hears of it if somebody else did it. */
export function secondStepRemovedEmail(locale: Locale, email: string, origin: string): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: "Une deuxième étape a été retirée de votre connexion",
        title: "Une deuxième étape a été retirée",
        body: "Une clé d’accès ou une application d’authentification vient d’être retirée de votre compte Loonext. Si c’était vous, vous n’avez rien à faire. Sinon, choisissez un nouveau mot de passe maintenant. Cela déconnecte tous vos autres appareils.",
        note: `Ce courriel a été envoyé à ${email}. Si vous n’arrivez pas à vous connecter, répondez-y.`,
      }
    : {
        subject: "A second step was removed from your sign-in",
        title: "A second step was removed",
        body: "A passkey or an authenticator app was just removed from your Loonext account. If this was you, there is nothing to do. If it was not, choose a new password now. That signs your other devices out.",
        note: `This email was sent to ${email}. If you can’t sign in, reply to it.`,
      };
  return build(locale, copy, resetButton(locale, origin));
}

/** After the fact. The address was proved, so the account opens at once and its owner hears how. */
export function newWayInEmail(locale: Locale, email: string, provider: "Google" | "Apple"): SignInEmail {
  const copy: Copy = locale === "fr-CA"
    ? {
        subject: `${provider} permet maintenant d’accéder à votre compte Loonext`,
        title: `${provider} permet maintenant d’accéder à votre compte`,
        body: `Quelqu’un vient de se connecter à votre compte Loonext avec ${provider} pour la première fois. Si c’était vous, vous n’avez rien à faire. Votre autre façon de vous connecter fonctionne toujours. Sinon, répondez à ce courriel et nous retirerons cet accès.`,
        note: `Ce courriel a été envoyé à ${email}.`,
      }
    : {
        subject: `${provider} can now open your Loonext account`,
        title: `${provider} can now open your account`,
        body: `Somebody just signed in to your Loonext account with ${provider} for the first time. If this was you, there is nothing to do. Your other way of signing in still works. If it was not, reply to this email and we will take that access away.`,
        note: `This email was sent to ${email}.`,
      };
  return build(locale, copy, {});
}

const resetButton = (locale: Locale, origin: string): Parts => ({
  link: `${origin}/reset-password`,
  button: locale === "fr-CA" ? "Choisir un nouveau mot de passe" : "Choose a new password",
});

const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const LINK_STYLE = "color:#66801F;";

interface Parts {
  code?: string;
  link?: string;
  before?: string;
  words?: string;
  button?: string;
}

function build(locale: Locale, copy: Copy, parts: Parts): SignInEmail {
  const { code, link, before, words, button } = parts;
  const href = link === undefined ? "" : escapeHtml(link);
  const rows = [
    cell("0 0 28px 0", `'Golos Text',${FONT}`, "font-size:18px;font-weight:600;color:#191B14;",
      `Lo<span style="${LINK_STYLE}">o</span>next`),
    cell("0 0 12px 0", FONT, "font-size:22px;line-height:30px;font-weight:700;color:#191B14;", escapeHtml(copy.title)),
    cell("0 0 20px 0", FONT, "font-size:15px;line-height:24px;color:#191B14;", escapeHtml(copy.body)),
  ];
  const text = [copy.title, copy.body];
  if (code !== undefined) {
    rows.push(cell("0 0 20px 0", FONT,
      "font-size:36px;line-height:44px;font-weight:700;letter-spacing:8px;color:#191B14;", code));
    text.push(code);
  }
  if (link !== undefined && button !== undefined) {
    rows.push(cell("0 0 28px 0", FONT, "font-size:15px;line-height:20px;",
      `<a href="${href}" target="_blank" style="display:inline-block;padding:12px 24px;border-radius:6px;background-color:#66801F;color:#ffffff;font-weight:600;text-decoration:none;">${escapeHtml(button)}</a>`));
    text.push(`${button}: ${link}`);
  } else if (link !== undefined) {
    rows.push(cell("0 0 28px 0", FONT, "font-size:13px;line-height:20px;color:#6E7163;",
      `${before} <a href="${href}" target="_blank" style="${LINK_STYLE}">${words}</a>.`));
    text.push(`${before} ${words}: ${link}`);
  }
  rows.push(cell("16px 0 0 0", FONT,
    "border-top:1px solid #E8E8E0;font-size:12px;line-height:18px;color:#6E7163;",
    `${escapeHtml(copy.note)}<br>Loonext, <a href="https://loonext.com" target="_blank" style="color:#6E7163;">loonext.com</a>`));
  text.push(copy.note);
  return { subject: copy.subject, html: page(locale, copy.title, rows), text: text.join("\n\n"), locale };
}

const cell = (padding: string, font: string, style: string, content: string) =>
  `<tr><td style="padding:${padding};font-family:${font};${style}">${content}</td></tr>`;

const page = (locale: Locale, title: string, rows: string[]) => `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="width:480px;max-width:100%;">
${rows.join("\n")}
</table>
</td></tr>
</table>
</body>
</html>`;
