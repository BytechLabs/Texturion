/**
 * #733 — one confirm dialog.
 *
 * "Are you sure?" used to be drawn by hand in every file: a Dialog, a Cancel, a
 * destructive button, each with its own width and its own idea of what pending
 * looks like. `ConfirmDialog` is the one of them. This scan fails when a file
 * builds the pattern again: a `<DialogFooter>` holding a cancel-style button
 * (outline or ghost) next to a `variant="destructive"` one.
 *
 * A dialog with fields to fill is not a confirm, so it may keep its own footer.
 * Each exception names why; an exception that stops matching anything fails
 * too, so the list cannot go stale.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "..");

/** Posix path under src/ -> why this dialog is not a simple confirm. */
const EXCEPTIONS: Record<string, string> = {
  "components/settings/delete-account-row.tsx":
    "typed confirmation: the owner types a word before the button unlocks",
  "components/settings/two-factor-row.tsx":
    "code entry and recovery-code steps of the 2FA enrolment wizard",
};

/**
 * The default-tone confirms (leave a workspace, require 2FA, unmerge, claim,
 * plan modules, US registration) are `<ConfirmDialog tone="default">` too. A
 * footer holding a cancel-style button next to a filled one is a confirm unless
 * the dialog has fields to fill, so these name why each is not one.
 */
const DEFAULT_EXCEPTIONS: Record<string, string> = {
  "app/(app)/settings/templates/template-dialog.tsx": "form: name and body",
  "components/attachments/photo-markup-dialog.tsx": "editor: a drawing canvas",
  "components/contacts/duplicate-contacts.tsx": "choice: which of two contacts to keep",
  "components/contacts/import-confirm.tsx": "import step: the consent question",
  "components/contacts/import-contacts-dialog.tsx": "import step: a file or this phone",
  "components/contacts/import-csv-steps.tsx": "import step: what each column is",
  "components/contacts/new-contact-dialog.tsx": "form: a new contact",
  "components/contacts/quote-customer.tsx": "form: a price for this customer",
  "components/tasks/time-off-form.tsx": "picker: the days somebody is away",
  "components/tasks/offer-times.tsx": "form: the times a customer can pick from",
  "components/onboarding/member-orientation.tsx":
    "welcome: a new teammate reads it, and nothing is being confirmed",
  "components/ownership/handover-confirm-dialog.tsx":
    "code entry: the footer belongs to a verification-code form",
  "components/saved-views/list-shown-picker.tsx": "form: a view's name and sharing",
  "components/settings/change-plan-dialog.tsx":
    "plan change: proration notices and a prepaid-year acknowledgement",
  "components/settings/choose-number-dialog.tsx": "picker: a business number",
  "components/settings/contact-fields-card.tsx": "form: a contact field",
  "components/settings/email-row.tsx": "form: a new email address",
  "components/settings/greeting-recorder.tsx": "form: a phone number to call",
  "components/settings/invite-row.tsx": "an invite: its role, its numbers and sending it again",
  "components/settings/invite-teammate.tsx": "form: who to invite, and what they can do",
  "components/settings/number-access-dialog.tsx": "form: who may use a number",
  "components/settings/number-hours-dialog.tsx": "form: a number's hours",
  "components/settings/number-identity-dialog.tsx": "form: a number's name",
  "components/settings/on-call-card.tsx": "form: who is on call, and until when",
  "components/settings/password-row.tsx": "form: a new password",
  "components/settings/port-fix-form.tsx": "form: what the old carrier turned down",
  "components/settings/provision-number-dialog.tsx": "form: area code and number search",
  "components/settings/tag-management-card.tsx":
    "form: what a tag means, and a picker for the tag to fold it into",
  "components/settings/two-factor-row.tsx": "enrolment wizard steps",
  "components/settings/webhook-form.tsx": "form: where a connection sends, and what",
  "components/tasks/booking-form.tsx": "form: who, which days and what time",
  "components/tasks/task-planning-ui.tsx": "form: a repeat rule",
  "components/tasks/working-hours-form.tsx": "form: a person's hours",
  "components/thread/send-later-menu.tsx": "picker: a date and time (the quiet-hours confirm moved)",
  "components/thread/snooze-menu.tsx": "form: a date and a note",
};

const FOOTER = /<DialogFooter\b[\s\S]*?<\/DialogFooter>/g;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith("(marketing")) continue;
      sourceFiles(full, out);
    } else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
      out.push(full);
    }
  }
  return out;
}

/** Does this footer hold a cancel-style button AND a destructive one? */
export function handBuiltConfirm(footer: string): boolean {
  return (
    footer.includes('variant="destructive"') &&
    /variant="(outline|ghost)"/.test(footer)
  );
}

/** Does this footer hold a cancel-style button AND a filled default one? */
export function handBuiltDefaultConfirm(footer: string): boolean {
  const buttons = footer.match(/<Button\b[^>]*>/g) ?? [];
  return (
    buttons.some((button) => /variant="(outline|ghost)"/.test(button)) &&
    buttons.some((button) => !/variant="(?!default")/.test(button))
  );
}

const files = sourceFiles(SRC).map((file) => ({
  path: relative(SRC, file).split(sep).join("/"),
  text: readFileSync(file, "utf8"),
}));

describe("#733 one ConfirmDialog", () => {
  it("recognises the hand-built pattern", () => {
    const built = `<DialogFooter>
      <Button variant="outline">Cancel</Button>
      <Button variant="destructive">Delete</Button>
    </DialogFooter>`;
    expect(handBuiltConfirm(built)).toBe(true);
    expect(
      handBuiltConfirm(
        `<DialogFooter><Button variant="ghost">Close</Button></DialogFooter>`,
      ),
    ).toBe(false);
  });

  it("no file hand-builds a cancel + destructive footer", () => {
    const offenders = files
      .filter(({ path }) => path !== "components/ui/confirm-dialog.tsx")
      .filter(({ path }) => !(path in EXCEPTIONS))
      .filter(({ text }) => (text.match(FOOTER) ?? []).some(handBuiltConfirm))
      .map(({ path }) => path);
    expect(
      offenders,
      "use <ConfirmDialog> from components/ui/confirm-dialog instead",
    ).toEqual([]);
  });

  it("every named exception still hand-builds one", () => {
    const stale = Object.keys(EXCEPTIONS).filter((path) => {
      const file = files.find((f) => f.path === path);
      return !file || !(file.text.match(FOOTER) ?? []).some(handBuiltConfirm);
    });
    expect(stale).toEqual([]);
  });

  it("recognises a hand-built default-tone confirm", () => {
    expect(
      handBuiltDefaultConfirm(`<DialogFooter>
        <Button variant="outline">Cancel</Button>
        <Button onClick={go}>Leave</Button>
      </DialogFooter>`),
    ).toBe(true);
    expect(
      handBuiltDefaultConfirm(`<DialogFooter>
        <Button variant="ghost">Close</Button>
      </DialogFooter>`),
    ).toBe(false);
    expect(
      handBuiltDefaultConfirm(`<DialogFooter>
        <Button variant="outline">Cancel</Button>
        <Button variant="destructive">Delete</Button>
      </DialogFooter>`),
    ).toBe(false);
  });

  it("no file hand-builds a cancel + default footer", () => {
    const offenders = files
      .filter(({ path }) => path !== "components/ui/confirm-dialog.tsx")
      .filter(({ path }) => !(path in DEFAULT_EXCEPTIONS))
      .filter(({ text }) =>
        (text.match(FOOTER) ?? []).some(handBuiltDefaultConfirm),
      )
      .map(({ path }) => path);
    expect(
      offenders,
      'use <ConfirmDialog tone="default"> from components/ui/confirm-dialog instead',
    ).toEqual([]);
  });

  it("every named default-tone exception still has such a footer", () => {
    const stale = Object.keys(DEFAULT_EXCEPTIONS).filter((path) => {
      const file = files.find((f) => f.path === path);
      return (
        !file || !(file.text.match(FOOTER) ?? []).some(handBuiltDefaultConfirm)
      );
    });
    expect(stale).toEqual([]);
  });

  it("is actually used, and the scan actually looked", () => {
    expect(files.length).toBeGreaterThan(200);
    const users = files.filter(({ text }) => text.includes("<ConfirmDialog"));
    expect(users.length).toBeGreaterThanOrEqual(30);
  });
});
