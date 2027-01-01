import { describe, expect, it } from "vitest";

import { ANDROID_CERTIFICATES, APPLE_APP_IDS, APPLE_APP_LINK_COMPONENTS } from "@loonext/shared";

import {
  ANDROID_PACKAGE,
  appleAppSiteAssociation,
  assetLinks,
  HANDLE_URLS_RELATION,
  LOGIN_CREDS_RELATION,
} from "./app-association";

/** Both files are published claims: a statement here says some app may act for this domain. */

const A_CERTIFICATE = "AA:BB:CC:DD:".repeat(8).slice(0, -1);
const AN_APP = "A1B2C3D4E5.com.loonext.ios";

describe("who our apps are", () => {
  it("is written the way Google and Apple read it, because neither reports a wrong one", () => {
    for (const certificate of ANDROID_CERTIFICATES) expect(certificate).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    // Without the team in front, Apple never connects the domain and never says so.
    for (const app of APPLE_APP_IDS) expect(app).toMatch(/^[A-Z0-9]{10}\.com\.loonext\.ios$/);
    // One phone alone would offer a passkey that the other can't ask for.
    expect(APPLE_APP_IDS.length > 0).toBe(ANDROID_CERTIFICATES.length > 0);
  });
});

describe("assetlinks.json", () => {
  it("authorises nobody while no certificate is known", () => {
    expect(assetLinks([])).toEqual([]);
  });

  it("names the app once, for passkeys and for links", () => {
    expect(assetLinks([A_CERTIFICATE])).toEqual([
      {
        relation: [LOGIN_CREDS_RELATION, HANDLE_URLS_RELATION],
        target: {
          namespace: "android_app",
          package_name: ANDROID_PACKAGE,
          sha256_cert_fingerprints: [A_CERTIFICATE],
        },
      },
    ]);
  });
});

describe("apple-app-site-association", () => {
  it("authorises nobody, for either feature, while no app is known", () => {
    expect(appleAppSiteAssociation([])).toEqual({
      applinks: { details: [] },
      webcredentials: { apps: [] },
    });
  });

  it("names our app for passkeys and for links, and for nothing else", () => {
    const document = appleAppSiteAssociation([AN_APP]);
    expect(document.webcredentials.apps).toEqual([AN_APP]);
    expect(document.applinks.details[0]?.appIDs).toEqual([AN_APP]);
    expect(Object.keys(document).toSorted()).toEqual(["applinks", "webcredentials"]);
  });

  it("claims named paths and never the wildcard", () => {
    // `*` would take a customer's quote page, opened from a text, away from the browser
    // and hand it to an app they can't sign in to.
    const paths = appleAppSiteAssociation([AN_APP]).applinks.details[0]?.components.map((one) => one["/"]);
    expect(paths).toEqual([...APPLE_APP_LINK_COMPONENTS]);
    expect(paths?.every((path) => path.startsWith("/") && path !== "*")).toBe(true);
  });
});
