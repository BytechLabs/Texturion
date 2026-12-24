import { Hono } from "hono";
import type { Context } from "hono";

import type { AppEnv } from "../context";
import type { Env } from "../env";

const APP_SCHEMES = { android: "com.loonext.android", ios: "com.loonext.ios" } as const;

type PhoneApp = keyof typeof APP_SCHEMES;

function isPhoneApp(value: string | undefined): value is PhoneApp {
  return value !== undefined && Object.hasOwn(APP_SCHEMES, value);
}

/**
 * GET /app-return/:app is where Stripe sends somebody who opened its page from a phone app.
 * Stripe only accepts web addresses, so this page passes them on. It has a link as well,
 * because Chrome may not open an app until something is tapped.
 */
export const appReturnRoutes = new Hono<AppEnv>();

appReturnRoutes.get("/app-return/:app", (c) => {
  const app = c.req.param("app");
  if (!isPhoneApp(app)) return c.notFound();
  const link = `${APP_SCHEMES[app]}://return`;
  const french = c.req.header("Accept-Language")?.trim().toLowerCase().startsWith("fr") === true;
  const label = french ? "Retour à Loonext" : "Back to Loonext";
  return c.html(`<!doctype html>
<html lang="${french ? "fr-CA" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${link}">
<title>Loonext</title>
<style>
:root { color-scheme: light dark; }
body { display: grid; min-height: 90vh; place-items: center; font: 500 1.125rem system-ui, sans-serif; }
a { padding: 1rem 1.5rem; border-radius: 0.75rem; background: light-dark(#1a1a1a, #f0f0f0); color: light-dark(#fff, #1a1a1a); text-decoration: none; }
</style>
</head>
<body><a href="${link}">${label}</a></body>
</html>`);
});

/** The phone app that asked to be returned to, or null for the website. */
export function returnApp(c: Context<AppEnv>): PhoneApp | null {
  const app = c.req.query("return_to");
  return isPhoneApp(app) ? app : null;
}

/** Where an outside page leads back to: the app that opened it, or [webPath] on the website. */
export function returnUrl(env: Env, app: PhoneApp | null, webPath: string): string {
  return app === null ? `${env.APP_ORIGIN}${webPath}` : `${env.API_ORIGIN}/app-return/${app}`;
}
