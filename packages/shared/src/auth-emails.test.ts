import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The emails and sign-in rules `scripts/ops/push-auth-emails.mjs` publishes to the hosted project on
 * each release. Nothing here connects to Supabase.
 */

const REPO = join(import.meta.dirname, "..", "..", "..");

const tool = (await import(join(REPO, "scripts", "ops", "push-auth-emails.mjs"))) as {
  authEmailSettings: (read?: (path: string) => string) => Record<string, string | number | boolean>;
  settingsThatDiffer: (
    wanted: Record<string, string | number | boolean>,
    hosted: Record<string, unknown>,
  ) => string[];
};

const settings = tool.authEmailSettings();

describe("the sign-in emails", () => {
  it("publishes every email with its subject", () => {
    const emails = Object.keys(settings).filter((name) => /^mailer_(subjects|templates)_/.test(name));
    expect(emails.toSorted()).toEqual([
      "mailer_subjects_confirmation",
      "mailer_subjects_email_change",
      "mailer_subjects_invite",
      "mailer_subjects_magic_link",
      "mailer_subjects_reauthentication",
      "mailer_subjects_recovery",
      "mailer_templates_confirmation_content",
      "mailer_templates_email_change_content",
      "mailer_templates_invite_content",
      "mailer_templates_magic_link_content",
      "mailer_templates_reauthentication_content",
      "mailer_templates_recovery_content",
    ]);
  });

  it.each([
    ["web", "apps/web/src/components/auth/email-code-step.tsx", /EMAIL_CODE_LENGTH = (\d+)/],
    ["Android", "apps/android/app/src/main/kotlin/com/loonext/android/features/auth/AuthScreens.kt", /EMAIL_CODE_LENGTH = (\d+)/],
    ["iOS", "apps/ios/Loonext/Features/Auth/AuthScreens.swift", /emailCodeLength = (\d+)/],
  ])("sends as many digits as the %s code screen takes", (_client, path, length) => {
    const [, digits] = length.exec(readFileSync(join(REPO, path), "utf8")) ?? [];
    expect(Number(digits)).toBe(settings.mailer_otp_length);
  });

  it("publishes the sign-in rules", () => {
    expect(settings).toMatchObject({
      mailer_otp_length: 8,
      mailer_otp_exp: 600,
      security_update_password_require_reauthentication: false,
      sessions_inactivity_timeout: 720,
      mfa_max_enrolled_factors: 4,
      password_hibp_enabled: true,
    });
  });

  it.each(["confirmation", "recovery", "email_change", "reauthentication"])(
    "says how long the %s email works",
    (name) => {
      const minutes = Number(settings.mailer_otp_exp) / 60;
      const email = settings[`mailer_templates_${name}_content`];
      expect(email).toContain(`works for ${minutes} minutes`);
      expect(email).toContain(`pendant ${minutes} minutes`);
    },
  );

  it.each(["confirmation", "recovery", "reauthentication"])("puts the code in the %s email", (name) => {
    expect(settings[`mailer_templates_${name}_content`]).toContain("{{ .Token }}");
  });

  it("reads a subject in either kind of quotes", () => {
    const config = [
      "otp_length = 6",
      "otp_expiry = 3600",
      "secure_password_change = false",
      "# inactivity_timeout = \"8h\"",
      'inactivity_timeout = "24h"',
      "max_enrolled_factors = 3",
      "[auth.email.template.invite]",
      String.raw`subject = "You\"re {{ printf \"%v\" }}"`,
      'content_path = "./a.html"',
      "",
      "[auth.email.template.recovery]",
      `subject = 'Say "hi"'`,
      'content_path = "./b.html"',
    ].join("\n");
    const read = (path: string) => (path === "supabase/config.toml" ? config : `<p>${path}</p>`);

    expect(tool.authEmailSettings(read)).toEqual({
      mailer_otp_length: 6,
      mailer_otp_exp: 3600,
      security_update_password_require_reauthentication: false,
      sessions_inactivity_timeout: 24,
      mfa_max_enrolled_factors: 3,
      password_hibp_enabled: true,
      mailer_subjects_invite: 'You"re {{ printf "%v" }}',
      mailer_templates_invite_content: "<p>./a.html</p>",
      mailer_subjects_recovery: 'Say "hi"',
      mailer_templates_recovery_content: "<p>./b.html</p>",
    });
  });

  it("stops when the config leaves a rule out", () => {
    expect(() => tool.authEmailSettings(() => "otp_length = 8")).toThrow("otp_expiry");
  });

  it("names only what the hosted project has different", () => {
    const hosted = { ...settings, mailer_otp_exp: 1, site_url: "https://example.test" };
    expect(tool.settingsThatDiffer(settings, hosted)).toEqual(["mailer_otp_exp"]);
  });
});
