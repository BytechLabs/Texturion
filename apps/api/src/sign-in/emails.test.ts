import { describe, expect, it } from "vitest";

import { confirmationEmail, emailChangeEmail, localeOf, passwordCodeEmail, recoveryEmail } from "./emails";

const LINK = "https://app.loonext.com/update-password?token_hash=abc&next=x";

describe("the emails about signing in", () => {
  it("lead with the code for a new account, and have no link a mail program could open", () => {
    const email = confirmationEmail("en", "ann@example.com", "01234567");
    expect(email.subject).toBe("01234567 is your Loonext code");
    expect(email.text).toContain("01234567");
    expect(email.html).not.toContain("token_hash");
  });

  it("carry the link beside a reset code", () => {
    const email = recoveryEmail("en", "ann@example.com", "01234567", LINK);
    expect(email.text).toContain(LINK);
    expect(email.html).toContain(LINK.replace("&", "&amp;"));
  });

  it("keep a reset code off the lock screen", () => {
    for (const locale of ["en", "fr-CA"] as const) {
      expect(recoveryEmail(locale, "ann@example.com", "01234567", LINK).subject).not.toContain("01234567");
    }
  });

  it("speak French to whoever chose it", () => {
    expect(localeOf({ user_metadata: { locale: "fr-CA" } })).toBe("fr-CA");
    expect(localeOf({ user_metadata: { locale: 7 } })).toBe("en");
    const email = passwordCodeEmail("fr-CA", "ann@example.com", "01234567");
    expect(email.html).toContain('<html lang="fr-CA">');
    expect(email.subject).toBe("01234567 est votre code Loonext");
  });

  it("show an address as text, whatever is in it", () => {
    const { html } = emailChangeEmail("en", '"<b>x</b>"@example.com', "new@example.com", LINK);
    expect(html).not.toContain("<b>");
  });
});
