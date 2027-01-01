import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// Both consent surfaces read clientEnv.NEXT_PUBLIC_GTM_ID — mock the env
// module so each test controls whether GTM (and therefore consent UI) exists.
const env = { NEXT_PUBLIC_GTM_ID: undefined as string | undefined };
vi.mock("@/public-env", () => ({ clientEnv: env }));

async function renderBanner(
  initialOpen?: boolean,
  locale: "en" | "fr-CA" = "en",
) {
  const { ConsentBanner } = await import("./consent-banner");
  return renderToStaticMarkup(
    <ConsentBanner initialOpen={initialOpen} locale={locale} />,
  );
}

async function renderPreferences(locale: "en" | "fr-CA" = "en") {
  const { ConsentPreferences } = await import("./consent-preferences");
  return renderToStaticMarkup(<ConsentPreferences locale={locale} />);
}

afterEach(() => {
  env.NEXT_PUBLIC_GTM_ID = undefined;
  vi.resetModules();
});

describe("ConsentBanner (#124)", () => {
  it("renders nothing when GTM is not configured (dev/CI/previews)", async () => {
    env.NEXT_PUBLIC_GTM_ID = undefined;
    await expect(renderBanner(true)).resolves.toBe("");
  });

  it("renders nothing on the server even with GTM configured (no CLS, no crawler noise)", async () => {
    env.NEXT_PUBLIC_GTM_ID = "GTM-MTL658DD";
    await expect(renderBanner()).resolves.toBe("");
  });

  it("asks with two equal one-tap answers and links the cookie policy", async () => {
    env.NEXT_PUBLIC_GTM_ID = "GTM-MTL658DD";
    const html = await renderBanner(true);
    expect(html).toContain("Allow cookies for analytics and ads?");
    expect(html).toContain(">Allow</button>");
    expect(html).toContain(">Decline</button>");
    expect(html).toContain('href="/legal/cookies"');
    expect(html).toContain('aria-label="Details about cookies"');
  });

  it("overlays instead of inserting (fixed positioning, BLUEPRINT CLS law)", async () => {
    env.NEXT_PUBLIC_GTM_ID = "GTM-MTL658DD";
    const html = await renderBanner(true);
    expect(html).toContain("fixed");
    expect(html).toContain("bottom-0");
  });

  it("uses French copy and the French policy route in the French shell", async () => {
    env.NEXT_PUBLIC_GTM_ID = "GTM-MTL658DD";
    const html = await renderBanner(true, "fr-CA");
    expect(html).toContain("Témoins d’analyse et de publicité");
    expect(html).toContain(">Accepter</button>");
    expect(html).toContain(">Refuser</button>");
    expect(html).toContain('href="/fr/temoins"');
    expect(html).not.toContain("Cookie policy");
  });
});

describe("ConsentPreferences (#124)", () => {
  it("renders nothing when GTM is not configured", async () => {
    env.NEXT_PUBLIC_GTM_ID = undefined;
    await expect(renderPreferences()).resolves.toBe("");
  });

  it("server-renders only the reserved well (interactive panel mounts client-side)", async () => {
    env.NEXT_PUBLIC_GTM_ID = "GTM-MTL658DD";
    const html = await renderPreferences();
    expect(html).not.toBe("");
    expect(html).not.toContain("Allow cookies");
  });
});

describe("ConsentPreferencesPanel (#124)", () => {
  async function renderPanel(
    choice: "granted" | "denied" | null,
    locale: "en" | "fr-CA" = "en",
  ): Promise<string> {
    const { ConsentPreferencesPanel } = await import("./consent-preferences");
    return renderToStaticMarkup(
      <ConsentPreferencesPanel
        choice={choice}
        onChoose={() => {}}
        locale={locale}
      />,
    );
  }

  it("states the no-choice-yet default honestly", async () => {
    const html = await renderPanel(null);
    expect(html).toContain("no optional cookies are set");
    expect(html).toContain("Allow cookies");
    expect(html).toContain("No thanks");
  });

  it("reflects a stored choice via aria-pressed", async () => {
    const granted = await renderPanel("granted");
    expect(granted).toContain("cookies allowed");
    expect(granted).toContain('aria-pressed="true"');
    const denied = await renderPanel("denied");
    expect(denied).toContain("no optional cookies");
  });

  it("renders the preference states and actions in French", async () => {
    const html = await renderPanel(null, "fr-CA");
    expect(html).toContain("aucun témoin facultatif");
    expect(html).toContain("Autoriser les témoins");
    expect(html).toContain("Non merci");
  });
});
