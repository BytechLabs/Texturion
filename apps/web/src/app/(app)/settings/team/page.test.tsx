/**
 * @vitest-environment happy-dom
 *
 * #521 — the note an owner can put on an invite.
 *
 * The assertions worth having are all about what happens when nobody uses it.
 * An optional field that quietly changes the shape of the request, blocks a
 * submit, or adds a step is not optional, and none of that is visible on the
 * screen: the invite still looks sent.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/provider";
import { chooseOption, selectedValue } from "@/test/simple-select-driver";
import TeamSettingsPage from "./page";

// `vi.mock` is hoisted above every `const` in this file, so the spies have to
// be created inside `vi.hoisted` — a plain `const` above the mock is still a
// temporal-dead-zone reference by the time the factory runs.
const { createInvite, resendInvite, updateInviteRole, updateRole, invites, company, members, session, newcomer } = vi.hoisted(
  () => ({
    createInvite: vi.fn(),
    resendInvite: vi.fn(),
    updateInviteRole: vi.fn(),
    updateRole: vi.fn(),
    // Mutable so a test can put a pending invite in the list; the default is
    // the empty workspace every other assertion here wants.
    invites: { rows: [] as Record<string, unknown>[] },
    company: { plan: "pro", seat_limit: 10, mfa_required_at: null },
    members: { rows: [] as Record<string, unknown>[] },
    session: { role: "owner", userId: "u1" },
    newcomer: { numbers: [] as Record<string, unknown>[] },
  }),
);

const OWNER = {
  id: "m1",
  user_id: "u1",
  role: "owner",
  display_name: "Dana",
  deactivated_at: null,
  created_at: "2026-01-01T00:00:00Z",
};

vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({
    isPending: false,
    isError: false,
    data: { data: members.rows },
    refetch: vi.fn(),
  }),
  useInvites: () => ({
    isPending: false,
    isError: false,
    data: { data: invites.rows },
    refetch: vi.fn(),
  }),
  useCreateInvite: () => ({ isPending: false, mutate: createInvite }),
  useResendInvite: () => ({ isPending: false, mutate: resendInvite }),
  useUpdateInvite: () => ({ isPending: false, mutate: updateInviteRole }),
  useRevokeInvite: () => ({ isPending: false, mutate: vi.fn() }),
  useUpdateMemberRole: () => ({ isPending: false, mutate: updateRole }),
  useDeactivateMember: () => ({ isPending: false, mutate: vi.fn() }),
  useMemberHoldings: () => ({
    isPending: false,
    data: { conversations: 0, tasks: 0 },
  }),
}));
vi.mock("@/lib/api/ownership", () => ({ useOwnership: () => ({ data: undefined }) }));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    isPending: false,
    isError: false,
    data: company,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => session,
  useCompanyId: () => "c_1",
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
// The other cards on this page each open their own queries. They are not what
// is under test, and mocking them keeps this harness about the invite form.
vi.mock("@/components/settings/ownership-card", () => ({
  OwnershipCard: () => null,
}));
vi.mock("@/components/settings/require-two-factor-card", () => ({
  RequireTwoFactorCard: () => null,
}));
vi.mock("@/components/settings/member-access-dialog", () => ({
  MemberAccessDialog: () => null,
  InviteNumbersDialog: () => null,
  withChosen: (numbers: { phone_number_id: string; level: string }[], chosen: Record<string, string>) =>
    numbers.map((number) => ({ ...number, level: chosen[number.phone_number_id] ?? number.level })),
}));
vi.mock("@/lib/api/numbers", () => ({
  useNewcomerNumbers: () => ({ data: { numbers: newcomer.numbers } }),
}));



beforeEach(() => {
  createInvite.mockReset();
  resendInvite.mockReset();
  updateInviteRole.mockReset();
  updateRole.mockReset();
  invites.rows = [];
  company.plan = "pro";
  company.seat_limit = 10;
  members.rows = [OWNER];
  session.role = "owner";
  session.userId = "u1";
  newcomer.numbers = [];
});

// Testing Library's automatic cleanup requires Vitest globals.
afterEach(cleanup);

describe("a team with no seats left", () => {
  beforeEach(() => {
    company.seat_limit = 3;
    members.rows = [OWNER, { ...OWNER, id: "m2", user_id: "u2" }, { ...OWNER, id: "m3", user_id: "u3" }];
  });

  it("offers a bigger plan in place of a form that would be refused", () => {
    company.plan = "starter";
    render(<TeamSettingsPage />);

    expect(screen.getByText("All 3 seats are in use.")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "See plans" }).getAttribute("href")).toBe(
      "/settings/billing?reason=seats",
    );
    expect(screen.queryByLabelText("Email")).toBeNull();
  });

  it("says what frees a seat when there is no bigger plan, in the reader's language", () => {
    render(
      <LocaleProvider userLocale="fr-CA">
        <TeamSettingsPage />
      </LocaleProvider>,
    );

    expect(screen.getByText(/annulez une invitation/)).toBeInstanceOf(Element);
    expect(screen.queryByRole("link", { name: "Voir les forfaits" })).toBeNull();
  });
});

describe("the members list", () => {
  it("keeps people who left folded away until they are asked for", () => {
    members.rows = [
      OWNER,
      { ...OWNER, id: "m3", user_id: "u3", role: "member", display_name: "Alex", deactivated_at: "2026-02-01T00:00:00Z" },
    ];
    render(<TeamSettingsPage />);
    const fold = screen.getByRole("button", { name: "Removed teammates" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Alex").closest("[hidden]")).toBeInstanceOf(Element);

    fireEvent.click(fold);
    expect(screen.getByText("Alex").closest("[hidden]")).toBeNull();
  });

  it("gives a member who cannot manage the team no menus", () => {
    session.role = "member";
    session.userId = "u2";
    members.rows = [OWNER, { ...OWNER, id: "m2", user_id: "u2", role: "member", display_name: "Sam" }];
    render(<TeamSettingsPage />);

    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();
    expect(screen.getByText("Only owners and admins can invite or remove teammates.")).toBeInstanceOf(Element);
  });

  it("offers no removal on the owner or on yourself", () => {
    session.role = "admin";
    session.userId = "u2";
    members.rows = [
      OWNER,
      { ...OWNER, id: "m2", user_id: "u2", role: "admin", display_name: "Sam" },
      { ...OWNER, id: "m3", user_id: "u3", role: "member", display_name: "Jo" },
    ];
    render(<TeamSettingsPage />);

    expect(menuOf("Dana")).toEqual(["Numbers they can use"]);
    expect(menuOf("Sam")).toEqual(["Numbers they can use"]);
    expect(menuOf("Jo")).toEqual(["Numbers they can use", "Remove from team"]);
  });
});

describe("the numbers an invite comes with", () => {
  const line = (id: string, label: string) => ({
    phone_number_id: id, number_e164: "+14155550100", label, level: "text", decided_by: "unruled", principal: null,
  });

  it("is chosen on the invite, and only what was chosen is sent", () => {
    newcomer.numbers = [line("n1", "Office"), line("n2", "Emergency")];
    render(<TeamSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Choose numbers" }));
    chooseOption(screen.getByRole("combobox", { name: /^Emergency/ }), "none");
    fireEvent.click(screen.getByRole("button", { name: "Make a link" }));
    return waitFor(() => {
      expect(createInvite.mock.calls[0][0]).toMatchObject({ role: "member", numbers: { n2: "none" } });
    });
  });

  it("isn't asked about with one number, or for an admin", () => {
    newcomer.numbers = [line("n1", "Office")];
    render(<TeamSettingsPage />);
    expect(screen.queryByRole("button", { name: "Choose numbers" })).toBeNull();
    cleanup();

    newcomer.numbers = [line("n1", "Office"), line("n2", "Emergency")];
    render(<TeamSettingsPage />);
    chooseOption(screen.getByRole("combobox", { name: "Role" }), "admin");
    expect(screen.queryByRole("button", { name: "Choose numbers" })).toBeNull();
  });
});

/** Opens the menu of [name], reads its choices and closes it again. */
function menuOf(name: string): (string | null)[] {
  fireEvent.keyDown(screen.getByRole("button", { name: `More actions for ${name}` }), { key: "Enter" });
  const choices = screen.getAllByRole("menuitem").map((item) => item.textContent);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return choices;
}

function noteField(): HTMLTextAreaElement {
  const button = screen.queryByRole("button", { name: "Add a note" });
  if (button) fireEvent.click(button);
  return screen.getByLabelText<HTMLTextAreaElement>("Note");
}

/** A pending invite, as GET /v1/invites returns one. */
function pendingInvite(note: string | null) {
  return {
    id: "ffffffff-1111-4222-8333-444444444444",
    company_id: "c_1",
    email: "tech@example.com",
    role: "member",
    invited_by: "u1",
    expires_at: "2099-01-01T00:00:00Z",
    accepted_at: null,
    revoked_at: null,
    created_at: "2026-07-10T00:00:00Z",
    note,
  };
}

function inviteSomebody(note?: string) {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "tech@example.com" },
  });
  if (note !== undefined) {
    fireEvent.change(noteField(), { target: { value: note } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Invite" }));
}

describe("the invite note (#521)", () => {
  it("sends the invite it always sent when the field is ignored", async () => {
    render(<TeamSettingsPage />);
    inviteSomebody();

    await waitFor(() => expect(createInvite).toHaveBeenCalled());
    // Not `""`. Blank means nobody wrote anything, and an empty string would
    // have this client claiming otherwise.
    expect(createInvite.mock.calls[0][0]).toEqual({
      email: "tech@example.com",
      role: "member",
      note: null,
    });
  });

  it("treats a note of nothing but spaces as no note", async () => {
    render(<TeamSettingsPage />);
    inviteSomebody("   \n  ");

    await waitFor(() => expect(createInvite).toHaveBeenCalled());
    expect(createInvite.mock.calls[0][0].note).toBeNull();
  });

  it("sends what the owner actually wrote", async () => {
    render(<TeamSettingsPage />);
    inviteSomebody("Riverside jobs are yours this month.");

    await waitFor(() => expect(createInvite).toHaveBeenCalled());
    expect(createInvite.mock.calls[0][0].note).toBe(
      "Riverside jobs are yours this month.",
    );
  });

  it("stops at the cap the server would refuse at", () => {
    render(<TeamSettingsPage />);
    expect(noteField().maxLength).toBe(500);
  });

  it("keeps the count out of the way until the writer is near the cap", () => {
    render(<TeamSettingsPage />);
    expect(screen.queryByText(/characters left/)).toBeNull();

    // A note most owners would write. Still no counter: a permanent one reads
    // as a word budget on a field most invites leave empty.
    fireEvent.change(noteField(), { target: { value: "x".repeat(200) } });
    expect(screen.queryByText(/characters left/)).toBeNull();

    fireEvent.change(noteField(), { target: { value: "x".repeat(460) } });
    expect(screen.getByText("40 characters left")).toBeInstanceOf(Element);

    fireEvent.change(noteField(), { target: { value: "x".repeat(499) } });
    expect(screen.getByText("1 character left")).toBeInstanceOf(Element);
  });

  it("says the note is read once on joining, and nothing about email", () => {
    render(<TeamSettingsPage />);
    noteField();
    expect(screen.getByText("They see it once, when they join.")).toBeInstanceOf(Element);
    // A brand-new address is emailed by Supabase Auth from a template this
    // repo does not control, and it carries no note. Only the fallback for an
    // address that already has an account renders one, so promising the mail
    // would be false for the ordinary invite.
    expect(screen.queryByText(/invite email/i)).toBeNull();
  });

  it("speaks the remaining count to a screen reader", () => {
    render(<TeamSettingsPage />);
    fireEvent.change(noteField(), { target: { value: "x".repeat(460) } });

    const count = screen.getByText("40 characters left");
    // Announced as it changes, and reachable from the field itself: the count
    // sits inside the one element `aria-describedby` points at.
    const region = count.closest("[aria-live]");
    expect(region).toBeInstanceOf(Element);
    expect(noteField().getAttribute("aria-describedby")).toBe(region?.id);
  });

  it("shows the owner what a pending invite says", () => {
    // No edit path exists by design, so a read path is the only way to check
    // it before the new member reads it once and it is gone.
    invites.rows = [pendingInvite("Riverside jobs are yours this month.")];
    render(<TeamSettingsPage />);

    expect(
      screen.getByText("Riverside jobs are yours this month."),
    ).toBeInstanceOf(Element);
  });

  it("adds nothing to a pending invite that was sent without one", () => {
    invites.rows = [pendingInvite(null)];
    render(<TeamSettingsPage />);

    expect(screen.getByText("tech@example.com")).toBeInstanceOf(Element);
    expect(document.querySelector("blockquote")).toBeNull();
  });

  it("asks for the note only when somebody wants to write one", () => {
    render(<TeamSettingsPage />);
    expect(screen.queryByLabelText("Note")).toBeNull();
    noteField();
    expect(screen.queryByRole("button", { name: "Add a note" })).toBeNull();
  });

  it("offers a new link in place of an expired one", () => {
    const invite = { ...pendingInvite(null), expires_at: "2000-01-01T00:00:00Z", allowed_actions: ["revoke", "resend"] };
    invites.rows = [invite];
    render(<TeamSettingsPage />);

    expect(screen.getByText("Expired")).toBeInstanceOf(Element);
    expect(menuOf("tech@example.com")).toEqual(["Cancel invite"]);
    fireEvent.click(screen.getByRole("button", { name: /Resend invite for tech@example.com/i }));
    expect(resendInvite.mock.calls[0][0]).toBe(invite.id);
  });
});

describe("an invite with no email (D225)", () => {
  const LINK = `https://app.example.test/invite/${"A".repeat(43)}`;
  const linkInvite = {
    ...pendingInvite(null), email: "", kind: "link", allowed_actions: ["revoke", "resend"],
  };

  it("makes a link and shows it, because nothing can read it back later", async () => {
    invites.rows = [linkInvite];
    render(<TeamSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Make a link" }));

    await waitFor(() => expect(createInvite).toHaveBeenCalled());
    const [[input, options]] = createInvite.mock.calls;
    expect(input).toEqual({ email: null, role: "member", note: null });
    act(() => { options.onSuccess({ ...linkInvite, email_sent: false, link: LINK }); });
    expect(screen.getByLabelText<HTMLInputElement>("Invite link").value).toBe(LINK);
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInstanceOf(Element);
  });

  it("asks for an email before inviting an admin", async () => {
    render(<TeamSettingsPage />);
    chooseOption(screen.getByLabelText("Role"), "admin");
    fireEvent.click(screen.getByRole("button", { name: "Make a link" }));

    await expect(screen.findByText("Enter their email to invite an admin.")).resolves.toBeInstanceOf(Element);
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("changes the role before they join, and makes a new link when the first is lost", () => {
    invites.rows = [linkInvite];
    render(<TeamSettingsPage />);
    chooseOption(screen.getByLabelText("Role for Invite link"), "bookkeeper");
    expect(updateInviteRole.mock.calls[0][0]).toEqual({ inviteId: linkInvite.id, role: "bookkeeper" });

    fireEvent.keyDown(screen.getByRole("button", { name: "More actions for Invite link" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "New link" }));
    act(() => { resendInvite.mock.calls[0][1].onSuccess({ ...linkInvite, link: LINK }); });
    expect(screen.getByLabelText<HTMLInputElement>("Invite link").value).toBe(LINK);
  });
});

describe("every role the picker offers (#789)", () => {
  it.each(["member", "admin", "read_only", "bookkeeper"])(
    "invites a %s",
    async (role) => {
      render(<TeamSettingsPage />);
      const picker = screen.getByLabelText("Role");
      chooseOption(picker, role);
      expect(selectedValue(picker)).toBe(role);
      inviteSomebody();

      await waitFor(() => expect(createInvite).toHaveBeenCalled());
      expect(createInvite.mock.calls[0][0]).toEqual({
        email: "tech@example.com",
        role,
        note: null,
      });
    },
  );

  it("names View only on the confirm when an admin gives themselves it", () => {
    session.role = "admin";
    session.userId = "u2";
    members.rows = [
      OWNER,
      { ...OWNER, id: "m2", user_id: "u2", role: "admin", display_name: "Sam" },
    ];
    render(<TeamSettingsPage />);

    chooseOption(screen.getByLabelText("Role for Sam"), "read_only");

    expect(
      screen.getByRole("button", { name: "Make me a view only" }),
    ).toBeInstanceOf(Element);
    // Nothing is sent until the admin confirms.
    expect(updateRole).not.toHaveBeenCalled();
  });
});
