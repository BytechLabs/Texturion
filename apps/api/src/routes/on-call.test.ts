/**
 * #244 — the rota and the acknowledgement.
 *
 * The acknowledgement tests are the ones that matter: this route exists to fix
 * diffusion of responsibility, and it only does that if the second person to
 * tap learns a NAME rather than being told they claimed it too.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { tellOnCallChanged } from "../notifications/on-call-notice";
import { onCallRoutes } from "./on-call";

vi.mock(import("../notifications/on-call-notice"), async (original) => ({
  ...await original(), tellOnCallChanged: vi.fn(async () => undefined),
}));

const env = completeEnv();
const COMPANY_ID = "5c1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "1d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const TECH_ID = "2d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const ALERT_ID = "3d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";

let auth: TestAuth;
const app = buildTestApp(onCallRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function world(
  options: {
    role?: string;
    members?: { role: string }[];
    acknowledge?: Record<string, unknown>;
    shifts?: Record<string, unknown>[];
    inserted?: Record<string, unknown>[];
    deleted?: { id: string }[];
  } = {},
): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, options.role ?? "owner"),
  );
  sb.on("GET", "/rest/v1/company_members", () =>
    options.members ?? [{ role: "member" }],
  );
  sb.on("POST", "/rest/v1/rpc/api_on_call_rota", () => options.shifts ?? []);
  sb.on("POST", "/rest/v1/on_call_shifts", () =>
    options.inserted ?? [{ id: "shift-1", user_id: TECH_ID }],
  );
  sb.on("DELETE", "/rest/v1/on_call_shifts", () =>
    options.deleted ?? [{ id: "shift-1" }],
  );
  sb.on("POST", "/rest/v1/rpc/api_acknowledge_alert", () =>
    options.acknowledge ?? { outcome: "acknowledged", kind: "missed_call" },
  );
  stubFetch(jwksRoute(auth), sb.route);
  return sb;
}

async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  return apiRequest(app, env, await auth.token(), `/v1/on-call${path}`, {
    companyId: COMPANY_ID,
    method,
    ...(body === undefined ? {} : { body }),
  });
}

const TONIGHT = {
  user_id: TECH_ID,
  starts_at: "2026-08-03T22:00:00.000Z",
  ends_at: "2026-08-04T07:00:00.000Z",
};

describe("#244 the rota", () => {
  it("ON-1: any member can see who is holding the phone", async () => {
    // The issue's own acceptance criterion. Knowing who is on call is not
    // privileged inside a crew — it is what stops two people driving to the
    // same job, and what stops a third assuming somebody else has it.
    world({ role: "member", shifts: [{ id: "shift-1", user_id: TECH_ID }] });

    const res = await call("GET", "");

    expect(res.status).toBe(200);
    expect((await res.json<{ data: unknown[] }>()).data).toHaveLength(1);
  });

  it("ON-2: only an owner or admin decides whose night it is", async () => {
    // Scheduling somebody else to be woken at 2am is a decision about their
    // life, not a preference. A member quietly assigning it to a colleague has
    // to be impossible rather than merely discouraged.
    world({ role: "member" });

    const res = await call("POST", "", TONIGHT);

    expect(res.status).toBe(403);
  });

  it("ON-3: the list is the database's own answer to who is rung, for this workspace", async () => {
    const sb = world();

    await call("GET", "");

    // Every shift there is would name two people on a night when one of them is rung.
    const read = sb.calls.find((c) => c.path === "/rest/v1/rpc/api_on_call_rota");
    expect(read?.body).toEqual({ p_company_id: COMPANY_ID });
    expect(sb.calls.some((c) => c.path === "/rest/v1/on_call_shifts")).toBe(false);
  });

  it("ON-4: a shift with no practical end is refused", async () => {
    // The failure this whole feature exists to prevent is one person silently
    // holding the phone forever. A year-long shift IS that state.
    world();

    const res = await call("POST", "", {
      ...TONIGHT,
      ends_at: "2027-08-04T07:00:00.000Z",
    });

    expect(res.status).toBe(422);
  });

  it("ON-4c: the person put on call is told, and a notice that fails doesn't undo the shift", async () => {
    const shift = { id: "shift-1", ...TONIGHT };
    world({ shifts: [shift] });
    vi.mocked(tellOnCallChanged).mockClear().mockRejectedValueOnce(new Error("push is down"));
    vi.spyOn(console, "error").mockReturnValue(undefined);

    expect((await call("POST", "", TONIGHT)).status).toBe(201);
    expect(vi.mocked(tellOnCallChanged).mock.calls[0][2]).toEqual({
      companyId: COMPANY_ID, actorId: expect.any(String), before: [shift],
    });
  });

  it("ON-4b: a shift that has begun starts now, so it covers the one before it", async () => {
    const sb = world();
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const sent = () => sb.calls.filter((c) => c.path === "/rest/v1/on_call_shifts").map((c) => c.body);
    const before = Date.now();
    await call("POST", "", { user_id: TECH_ID, starts_at: ago(12), ends_at: ago(-40) });
    const [begun] = sent() as { starts_at: string }[];
    expect(Date.parse(begun.starts_at)).toBeGreaterThanOrEqual(before);

    const later = ago(-5);
    await call("POST", "", { user_id: TECH_ID, starts_at: later, ends_at: ago(-19) });
    expect(sent()[1]).toMatchObject({ starts_at: later });
  });

  it("ON-5: somebody from another crew cannot be put on call", async () => {
    world({ members: [] });

    const res = await call("POST", "", TONIGHT);

    expect(res.status).toBe(422);
    const body = await res.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("not on your team");
  });

  it("ON-5b: somebody who has left the team cannot be put on call", async () => {
    // The app's own list leaves them out. No alert reaches somebody who has
    // left, so a shift of theirs is a night nobody holds the phone.
    const sb = world({ members: [] });

    const res = await call("POST", "", TONIGHT);

    expect(res.status).toBe(422);
    const asked = sb.calls.find((c) => c.path === "/rest/v1/company_members" && c.url.searchParams.has("user_id"));
    expect(asked?.url.searchParams.get("deactivated_at")).toBe("is.null");
    expect(sb.calls.some((c) => c.method === "POST" && c.path === "/rest/v1/on_call_shifts")).toBe(false);
  });

  it.each(["read_only", "bookkeeper"])("ON-5c: a %s can't be put on call, no call rings them", async (role) => {
    const sb = world({ members: [{ role }] });

    const res = await call("POST", "", TONIGHT);

    expect(res.status).toBe(422);
    const body = await res.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("can't answer customers");
    expect(sb.calls.some((c) => c.path === "/rest/v1/on_call_shifts")).toBe(false);
  });
});

describe("#244 acknowledging", () => {
  it("ON-6: one tap puts a name on it", async () => {
    const sb = world();

    const res = await call("POST", `/alerts/${ALERT_ID}/acknowledge`);

    expect(res.status).toBe(200);
    expect((await res.json<{ outcome: string }>()).outcome).toBe(
      "acknowledged",
    );
    // The AUTHENTICATED user's id, not the membership row's — the name that
    // ends up on the alert has to be the human who tapped.
    const rpc = sb.calls.find(
      (c) => c.path === "/rest/v1/rpc/api_acknowledge_alert",
    );
    expect(rpc?.body).toMatchObject({ p_user_id: auth.subject });
  });

  it("ON-7: the second tapper is told WHOSE it is, not that they claimed it", async () => {
    // The fix for diffusion of responsibility only works if the answer names
    // somebody. "Acknowledged" to both leaves two people each believing they
    // own it — the original failure with extra steps.
    world({
      acknowledge: {
        outcome: "already_acknowledged",
        acknowledged_by: TECH_ID,
        acknowledged_at: "2026-08-03T23:05:00.000Z",
      },
    });

    const res = await call("POST", `/alerts/${ALERT_ID}/acknowledge`);

    // 200, not 409: the caller did nothing wrong, and what the app needs is
    // the name so it can say "Sam has this" rather than "conflict".
    expect(res.status).toBe(200);
    const body = await res.json<{
      outcome: string;
      acknowledged_by: string;
    }>();
    expect(body.outcome).toBe("already_acknowledged");
    expect(body.acknowledged_by).toBe(TECH_ID);
  });

  it("ON-8: whoever is actually awake may claim it, not only the rota's name", async () => {
    // Refusing a member because the shift named somebody else would leave the
    // alert widening while a human is already pulling their boots on.
    world({ role: "member" });

    const res = await call("POST", `/alerts/${ALERT_ID}/acknowledge`);

    expect(res.status).toBe(200);
  });

  it("ON-9: an alert from another workspace is not found", async () => {
    world({ acknowledge: { outcome: "not_found" } });

    const res = await call("POST", `/alerts/${ALERT_ID}/acknowledge`);

    expect(res.status).toBe(404);
  });
});
