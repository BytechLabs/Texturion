import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * What `scripts/ops/push-auth-emails.mjs` publishes to the hosted project on
 * each release. Nothing here connects to Supabase.
 */

const REPO = join(import.meta.dirname, "..", "..", "..");

const tool = (await import(join(REPO, "scripts", "ops", "push-auth-emails.mjs"))) as {
  authEmailSettings: (read?: (path: string) => string) => Record<string, string | number>;
  settingsThatDiffer: (
    wanted: Record<string, string | number>,
    hosted: Record<string, unknown>,
  ) => string[];
};

const settings = tool.authEmailSettings();

describe("the sign-in emails", () => {
  it("publishes every email with its subject", () => {
    expect(Object.keys(settings).toSorted()).toEqual([
      "mailer_otp_exp",
      "mailer_otp_length",
      "mailer_subjects_confirmation",
      "mailer_subjects_email_change",
      "mailer_subjects_invite",
      "mailer_subjects_magic_link",
      "mailer_subjects_recovery",
      "mailer_templates_confirmation_content",
      "mailer_templates_email_change_content",
      "mailer_templates_invite_content",
      "mailer_templates_magic_link_content",
      "mailer_templates_recovery_content",
    ]);
  });

  it("asks for as many digits as the code screens take", () => {
    expect(settings.mailer_otp_length).toBe(6);
  });

  it.each(["confirmation", "recovery"])("puts the code in the %s email", (name) => {
    expect(settings[`mailer_templates_${name}_content`]).toContain("{{ .Token }}");
  });

  it("reads a subject in either kind of quotes", () => {
    const config = [
      "otp_length = 6",
      "otp_expiry = 3600",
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
      mailer_subjects_invite: 'You"re {{ printf "%v" }}',
      mailer_templates_invite_content: "<p>./a.html</p>",
      mailer_subjects_recovery: 'Say "hi"',
      mailer_templates_recovery_content: "<p>./b.html</p>",
    });
  });

  it("names only what the hosted project has different", () => {
    const hosted = { ...settings, mailer_otp_exp: 1, site_url: "https://example.test" };
    expect(tool.settingsThatDiffer(settings, hosted)).toEqual(["mailer_otp_exp"]);
  });
});
