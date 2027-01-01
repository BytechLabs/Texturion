/**
 * #473 — the two files that let the native apps enrol passkeys against this
 * domain.
 *
 * Android's Credential Manager fetches `/.well-known/assetlinks.json` and
 * Apple's `webcredentials` fetches `/.well-known/apple-app-site-association`.
 * Both refuse the ceremony unless they find their own app named there. Neither
 * is optional, and neither can be faked: the values are cryptographic
 * identities issued by the stores.
 *
 * Who our apps are is in `packages/shared/src/our-apps.ts`, because the server's sign-in
 * goes by the same list. An app that isn't in it is an honest empty list here: "no app is
 * authorised".
 *
 * The apps read these same files back as a capability probe before offering a
 * passkey at all, so an unconfigured domain shows no button rather than a button
 * that always fails.
 */

import { ANDROID_CERTIFICATES, APPLE_APP_IDS, APPLE_APP_LINK_COMPONENTS } from "@loonext/shared";

export { ANDROID_APP_LINK_PATHS } from "@loonext/shared";
export const ANDROID_PACKAGE = "com.loonext.android";

/**
 * WebAuthn's relation. A passkey created by the app works on this site and vice
 * versa, which is the whole point: one second factor, not one per client.
 */
export const LOGIN_CREDS_RELATION = "delegate_permission/common.get_login_creds";

/**
 * #613 — Android App Links. What lets Play services verify that this domain
 * agrees the app may handle its https links.
 *
 * A SECOND relation on the same statement rather than a second statement, which
 * is how Google's own tooling reads it: one target, every relation it is
 * trusted for.
 *
 * This authorises the app to be a VERIFIED handler; it does not decide WHICH
 * paths it handles. That scoping lives in the manifest's intent filter, from the
 * same shared list Apple's components are built from — see
 * packages/shared/src/app-links.ts for why the list is narrow.
 */
export const HANDLE_URLS_RELATION = "delegate_permission/common.handle_all_urls";

export interface AssetLinkStatement {
  relation: string[];
  target: {
    namespace: string;
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

export function assetLinks(certificates = ANDROID_CERTIFICATES): AssetLinkStatement[] {
  if (certificates.length === 0) return [];
  return [
    {
      relation: [LOGIN_CREDS_RELATION, HANDLE_URLS_RELATION],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: [...certificates],
      },
    },
  ];
}

export interface AppleAppSiteAssociation {
  applinks: {
    details: { appIDs: string[]; components: { "/": string }[] }[];
  };
  webcredentials: { apps: string[] };
}

/**
 * The apple-app-site-association document.
 *
 * TWO features from one file, and Apple fetches it once for both.
 *
 * `webcredentials` (#473) is what lets a passkey enrolled in the app be the
 * same credential the web app sees. `applinks` (#613) is what makes a tap on
 * an https link open the app — declared in the entitlement since the app was
 * built, routed by `parsePushRoute` since then, and never once working, because
 * nothing served this file at all. An unassociated domain is indistinguishable
 * from an ordinary web link: no error, no warning, every tap quietly landing in
 * Safari.
 *
 * `appclips` is a third feature this domain does not claim.
 *
 * ## Both halves stay inert without an app id
 *
 * `details` is omitted entirely rather than listed with an empty `appIDs`,
 * because those are different claims: an empty details list says "no app handles
 * these paths", and a detail naming no app is a malformed one Apple may or may
 * not ignore. The narrow reading is the safe one.
 */
export function appleAppSiteAssociation(apps = APPLE_APP_IDS): AppleAppSiteAssociation {
  return {
    applinks: {
      details:
        apps.length === 0
          ? []
          : [
              {
                appIDs: [...apps],
                components: APPLE_APP_LINK_COMPONENTS.map((path) => ({
                  "/": path,
                })),
              },
            ],
    },
    webcredentials: { apps: [...apps] },
  };
}

/**
 * The manifest's intent-filter paths, re-exported so the Android guard and the
 * Apple document are visibly reading one list.
 */

