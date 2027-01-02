import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AuthLayout, { metadata as authMetadata } from "./layout";
import InviteTitleLayout, {
  generateMetadata as inviteMetadata,
} from "./invite/[token]/layout";
import LoginTitleLayout, { generateMetadata as loginMetadata } from "./login/layout";
import NativeCaptchaPage from "./native-captcha/page";
import ResetTitleLayout, {
  generateMetadata as resetMetadata,
} from "./reset-password/layout";
import SignupTitleLayout, {
  generateMetadata as signupMetadata,
} from "./signup/layout";
import UpdateTitleLayout, {
  generateMetadata as updateMetadata,
} from "./update-password/layout";

// The (auth) group layout pulls in the app shell providers (TanStack Query,
// the wordmark), and the invite segment layout mounts the shared gate escape
// cluster. We only assert static `metadata` and layout shape, so stub those
// imports to keep this a node-only unit test.
vi.mock("@/components/shell/wordmark", () => ({ Wordmark: () => null }));
vi.mock("@/components/shell/gate-header", () => ({
  GateEscape: () => <div data-testid="gate-escape" />,
}));
vi.mock("../app-providers", () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}));
const request = { headers: new Headers() };
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("../root-document", () => ({
  metadata: {},
  RootDocument: ({ children }: { children: React.ReactNode }) => children,
}));

describe("(auth) group layout", () => {
  it("provides a single main landmark around each step, including the native captcha", async () => {
    for (const step of [<form key="signup" />, <NativeCaptchaPage key="native" />]) {
      const page = await AuthLayout({ children: <div data-testid="auth-step">{step}</div> });
      const html = renderToStaticMarkup(page);
      expect(html.match(/<main\b/g)).toHaveLength(1);
      expect(html.split("<main")[1]?.split("</main>")[0]).toContain('data-testid="auth-step"');
    }
  });

  it("takes the whole auth surface out of search indexes", () => {
    // Transactional pages: noindex is the industry-standard posture, and the
    // per-route step layouts inherit it (no robots override on them).
    expect(authMetadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("per-route auth tab titles (wrapped by the root '%s · Loonext')", () => {
  it("names each auth screen and never restates robots (inherited)", async () => {
    await expect(loginMetadata()).resolves.toEqual({ title: "Sign in" });
    await expect(signupMetadata()).resolves.toEqual({ title: "Create your account" });
    await expect(resetMetadata()).resolves.toEqual({ title: "Reset your password" });
    await expect(updateMetadata()).resolves.toEqual({ title: "Choose a new password" });
    await expect(inviteMetadata()).resolves.toEqual({ title: "Accept your invitation" });
  });

  it("names the tab in the reader's language", async () => {
    request.headers = new Headers({ "accept-language": "fr-CA,fr;q=0.9" });
    await expect(loginMetadata()).resolves.toEqual({ title: "Connexion" });
    request.headers = new Headers();
  });

  it("renders children untouched (metadata-only segment layouts)", () => {
    const child = "step" as unknown as React.ReactNode;
    expect(LoginTitleLayout({ children: child })).toBe(child);
    expect(SignupTitleLayout({ children: child })).toBe(child);
    expect(ResetTitleLayout({ children: child })).toBe(child);
    expect(UpdateTitleLayout({ children: child })).toBe(child);
  });

  it("invite layout renders children plus the shared gate escape (#207)", () => {
    const markup = renderToStaticMarkup(
      <InviteTitleLayout>
        <div data-testid="invite-child" />
      </InviteTitleLayout>,
    );
    expect(markup).toContain('data-testid="invite-child"');
    expect(markup).toContain('data-testid="gate-escape"');
  });
});
