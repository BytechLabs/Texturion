// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/provider";
import { chooseOption, selectedValue } from "@/test/simple-select-driver";
import TeamSettingsPage from "./page";

// `vi.mock` is hoisted above every `const` in this file, so the spies have to
// be created inside `vi.hoisted` — a plain `const` above the mock is still a
// temporal-dead-zone reference by the time the factory runs.
const { updateCompany, createInvite, resendInvite, revokeInvite, updateInvite, updateRole, writeText, invites, company, members, session, newcomer } = vi.hoisted(
  () => ({
    updateCompany: vi.fn(),
    createInvite: vi.fn(),
    resendInvite: vi.fn(),
    revokeInvite: vi.fn(),
    updateInvite: vi.fn(),
    writeText: vi.fn(),
    updateRole: vi.fn(),
    // Mutable so a test can put a pending invite in the list; the default is
    // the empty workspace every other assertion here wants.
    invites: { rows: [] as Record<string, unknown>[] },
    company: { plan: "pro", seat_limit: 10, mfa_required_at: null, response_stats_per_member: false },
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
  useUpdateInvite: () => ({ isPending: false, mutate: updateInvite }),
  useRevokeInvite: () => ({ isPending: false, mutate: revokeInvite }),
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
  useUpdateCompany: () => ({ isPending: false, mutate: updateCompany }),
  useSettingChoices: () => ({ data: { data: [] } }),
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
vi.mock("@/components/settings/person-numbers", () => ({
  MemberNumbers: () => null,
  InviteNumbers: () => null,
  withChosen: (numbers: { phone_number_id: string; level: string }[], chosen: Record<string, string>) =>
    numbers.map((number) => ({ ...number, level: chosen[number.phone_number_id] ?? number.level })),
}));
vi.mock("@/lib/api/numbers", () => ({
  useNewcomerNumbers: () => ({ data: { numbers: newcomer.numbers } }),
}));


beforeEach(() => {
  createInvite.mockReset();
  resendInvite.mockReset();
  revokeInvite.mockReset();
  updateInvite.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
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

const JO = { ...OWNER, id: "m3", user_id: "u3", role: "member", display_name: "Jo" };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const startInviting = () => {
  render(<TeamSettingsPage />);
  press("Invite a teammate");
};
const byEmail = (address: string) => {
  press("Invite by email");
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: address } });
};

// D377
describe("results for each person", () => {
  const name = "Show results for each person";
  beforeEach(() => {
    company.response_stats_per_member = false;
    updateCompany.mockReset();
  });

  it("is the owner's switch, and says that everybody sees them", () => {
    members.rows = [OWNER, JO];
    render(<TeamSettingsPage />);
    expect(screen.getByText(/^In For you, everyone on the team sees/)).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("switch", { name }));
    expect(updateCompany.mock.calls[0]?.[0]).toEqual({ response_stats_per_member: true });
  });

  it("isn't offered to an admin, or to a crew of one unless it is on", () => {
    members.rows = [OWNER, JO];
    session.role = "admin";
    const { unmount } = render(<TeamSettingsPage />);
    expect(screen.queryByRole("switch", { name })).toBeNull();
    unmount();

    session.role = "owner";
    members.rows = [OWNER, { ...JO, deactivated_at: "2026-06-01T00:00:00Z" }];
    const alone = render(<TeamSettingsPage />);
    expect(screen.queryByRole("switch", { name })).toBeNull();
    alone.unmount();

    company.response_stats_per_member = true;
    render(<TeamSettingsPage />);
    expect(screen.getByRole("switch", { name }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("a team with no seats left", () => {
  beforeEach(() => {
    company.seat_limit = 3;
    members.rows = [OWNER, { ...OWNER, id: "m2", user_id: "u2" }, JO];
  });

  it("offers a bigger plan in place of an invite that would be refused", () => {
    company.plan = "starter";
    render(<TeamSettingsPage />);

    expect(screen.getByText("All 3 seats are in use.")).toBeInstanceOf(Element);
    expect(screen.getByRole("link", { name: "See plans" }).getAttribute("href")).toBe(
      "/settings/billing?reason=seats",
    );
    expect(screen.queryByRole("button", { name: "Invite a teammate" })).toBeNull();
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

describe("the people on the team", () => {
  it("keeps people who left folded away until they are asked for", () => {
    members.rows = [OWNER, { ...JO, display_name: "Alex", deactivated_at: "2026-02-01T00:00:00Z" }];
    render(<TeamSettingsPage />);
    expect(screen.queryByText("Alex")).toBeNull();

    press("Removed (1)");
    expect(screen.getByText("Alex")).toBeInstanceOf(Element);
  });

  it("gives a member who can't manage the team nothing to press", () => {
    session.role = "member";
    session.userId = "u3";
    members.rows = [OWNER, JO];
    render(<TeamSettingsPage />);

    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.getByText("Only owners and admins can invite or remove teammates.")).toBeInstanceOf(Element);
  });

  it("opens nothing for the owner, and doesn't offer to remove yourself", () => {
    session.role = "admin";
    session.userId = "u2";
    members.rows = [OWNER, { ...OWNER, id: "m2", user_id: "u2", role: "admin", display_name: "Sam" }, JO];
    render(<TeamSettingsPage />);
    expect(screen.queryByRole("button", { name: /Dana/ })).toBeNull();

    press(/Sam/);
    expect(screen.queryByRole("button", { name: "Remove from team" })).toBeNull();
    press("Close");
    press(/Jo/);
    press("Remove from team");
    // One window at a time.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Remove Jo?" })).toBeInstanceOf(Element);
  });

  it("asks an admin who gives up their own role, and names it", () => {
    session.role = "admin";
    session.userId = "u2";
    members.rows = [OWNER, { ...OWNER, id: "m2", user_id: "u2", role: "admin", display_name: "Sam" }];
    render(<TeamSettingsPage />);
    press(/Sam/);
    chooseOption(screen.getByLabelText("Role"), "read_only");

    expect(screen.getByRole("button", { name: "Change to View only" })).toBeInstanceOf(Element);
    expect(updateRole).not.toHaveBeenCalled();
  });
});

describe("inviting somebody by link (D225)", () => {
  const LINK = `https://app.example.test/invite/${"A".repeat(43)}`;
  const madeLink = async () => {
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jake" } });
    press("Copy a link");
    await waitFor(() => expect(createInvite).toHaveBeenCalledOnce());
    createInvite.mock.calls[0][1].onSuccess({ email_sent: false, link: LINK });
  };

  it("makes one in one press and copies it", async () => {
    startInviting();
    await madeLink();
    expect(createInvite.mock.calls[0][0]).toEqual({ email: null, name: "Jake", role: "member", note: null });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writeText.mock.calls).toEqual([[LINK]]);
  });

  it("shows it when the browser won't copy, because nothing can read it back later", async () => {
    writeText.mockRejectedValueOnce(new Error("not allowed"));
    startInviting();
    await madeLink();
    expect((await screen.findByLabelText<HTMLInputElement>("Invite link")).value).toBe(LINK);
    press("Copy link");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("needs to know who it is for, so two waiting links can be told apart", async () => {
    startInviting();
    press("Copy a link");
    await expect(screen.findByText("Enter their name.")).resolves.toBeInstanceOf(Element);
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("is one press away again after choosing email", () => {
    startInviting();
    byEmail("tech@example.com");
    expect(screen.queryByRole("button", { name: "Copy a link" })).toBeNull();
    press("Use a link instead");
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.getByRole("button", { name: "Copy a link" })).toBeInstanceOf(Element);
  });

  it("asks for an email in its place for an admin", async () => {
    startInviting();
    chooseOption(screen.getByLabelText("Role"), "admin");
    expect(screen.queryByRole("button", { name: "Use a link instead" })).toBeNull();
    press("Send invite");
    await expect(screen.findByText("Enter a valid email address.")).resolves.toBeInstanceOf(Element);
    expect(createInvite).not.toHaveBeenCalled();
  });
});

describe("inviting somebody by email", () => {
  it.each(["member", "admin", "read_only", "bookkeeper"])("invites a %s (#789)", async (role) => {
    startInviting();
    byEmail("tech@example.com");
    const picker = screen.getByLabelText("Role");
    chooseOption(picker, role);
    expect(selectedValue(picker)).toBe(role);
    press("Send invite");

    await waitFor(() => expect(createInvite).toHaveBeenCalledOnce());
    expect(createInvite.mock.calls[0][0]).toEqual({ email: "tech@example.com", role, note: null });
  });

  it("offers the link when the email couldn't be sent", async () => {
    startInviting();
    byEmail("tech@example.com");
    press("Send invite");
    await waitFor(() => expect(createInvite).toHaveBeenCalledOnce());
    createInvite.mock.calls[0][1].onSuccess({ id: "i1", email_sent: false });
    await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
  });
});

describe("the note on an invite (#521)", () => {
  const noteField = () => {
    const button = screen.queryByRole("button", { name: "Add a note" });
    if (button) fireEvent.click(button);
    return screen.getByLabelText<HTMLTextAreaElement>("Note");
  };
  const write = (value: string) => fireEvent.change(noteField(), { target: { value } });

  beforeEach(() => {
    startInviting();
    byEmail("tech@example.com");
  });

  it.each([
    ["Riverside is yours this month.", "Riverside is yours this month."],
    ["   \n  ", null],
  ])("sends %j as %j", async (written, note) => {
    write(written);
    press("Send invite");
    await waitFor(() => expect(createInvite).toHaveBeenCalledOnce());
    expect(createInvite.mock.calls[0][0].note).toBe(note);
  });

  it("stops at the cap the server would refuse at, and counts only near it", () => {
    expect(noteField().maxLength).toBe(500);
    write("x".repeat(200));
    expect(screen.queryByText(/characters left/)).toBeNull();
    write("x".repeat(460));
    // Announced as it changes, and reachable from the field itself.
    const region = screen.getByText("40 characters left").closest("[aria-live]");
    expect(noteField().getAttribute("aria-describedby")).toBe(region?.id);
    write("x".repeat(499));
    expect(screen.getByText("1 character left")).toBeInstanceOf(Element);
  });

  it("says it is read once on joining, and nothing about email", () => {
    noteField();
    // A new address is emailed by Supabase Auth from a template that carries no note.
    expect(screen.getByText("They see it once, when they join.")).toBeInstanceOf(Element);
    expect(screen.queryByText(/invite email/i)).toBeNull();
  });
});

describe("the numbers an invite comes with", () => {
  const line = (id: string, label: string) => ({
    phone_number_id: id, number_e164: "+14155550100", label, level: "text", decided_by: "unruled", principal: null,
  });

  it("are chosen on the invite, and only what was chosen is sent", async () => {
    newcomer.numbers = [line("n1", "Office"), line("n2", "Emergency")];
    startInviting();
    chooseOption(screen.getByRole("combobox", { name: /^Emergency/ }), "none");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jake" } });
    press("Copy a link");
    await waitFor(() => expect(createInvite).toHaveBeenCalledOnce());
    expect(createInvite.mock.calls[0][0]).toMatchObject({ role: "member", numbers: { n2: "none" } });
  });

  it("start at what a new member gets", () => {
    newcomer.numbers = [line("n1", "Office"), { ...line("n2", "Emergency"), level: "none" }];
    startInviting();
    expect(selectedValue(screen.getByRole("combobox", { name: /^Emergency/ }))).toBe("none");
  });

  it("aren't asked about with one number, or for an admin", () => {
    newcomer.numbers = [line("n1", "Office")];
    startInviting();
    expect(screen.queryByText("Numbers they can use")).toBeNull();
    cleanup();

    newcomer.numbers = [line("n1", "Office"), line("n2", "Emergency")];
    startInviting();
    expect(screen.getByText("Numbers they can use")).toBeInstanceOf(Element);
    chooseOption(screen.getByLabelText("Role"), "admin");
    expect(screen.queryByText("Numbers they can use")).toBeNull();
  });
});

describe("somebody who hasn't joined yet", () => {
  const LINK = `https://app.example.test/invite/${"B".repeat(43)}`;
  const emailed = {
    id: "ffffffff-1111-4222-8333-444444444444",
    company_id: "c_1",
    email: "tech@example.com",
    role: "member",
    invited_by: "u1",
    expires_at: "2099-01-01T00:00:00Z",
    accepted_at: null,
    revoked_at: null,
    created_at: "2026-07-10T00:00:00Z",
    note: null,
    allowed_actions: ["revoke", "resend"],
  };
  const linked = { ...emailed, email: "", name: "Jake", kind: "link" };
  const show = (invite: Record<string, unknown>, name: RegExp) => {
    invites.rows = [invite];
    render(<TeamSettingsPage />);
    press(name);
  };

  it("shows what the invite says, because it can't be changed", () => {
    show({ ...emailed, note: "Riverside is yours this month." }, /tech@example\.com.*Waiting/);
    expect(screen.getByText("Riverside is yours this month.")).toBeInstanceOf(Element);
  });

  it("can be sent the invite again once it has expired", () => {
    show({ ...emailed, expires_at: "2000-01-01T00:00:00Z" }, /Expired/);
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    press("Send again");
    expect(resendInvite.mock.calls[0][0]).toBe(emailed.id);
  });

  it("gets another role, or a new link when the first is lost", async () => {
    show(linked, /Jake.*Waiting/);
    chooseOption(screen.getByLabelText("Role"), "bookkeeper");
    expect(updateInvite.mock.calls[0][0]).toEqual({ inviteId: emailed.id, role: "bookkeeper" });

    press("Copy a new link");
    resendInvite.mock.calls[0][1].onSuccess({ ...linked, link: LINK });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writeText.mock.calls).toEqual([[LINK]]);
  });

  it("can be cancelled", () => {
    show(linked, /Jake.*Waiting/);
    press("Cancel invite");
    expect(revokeInvite.mock.calls[0][0]).toBe(emailed.id);
  });
});
