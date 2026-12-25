import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import type { Env } from "../env";
import { completeEnv, stubFetch } from "../test/support";
import {
  isSealed,
  openPortCredential,
  sealPortCredential,
  sealStoredPortCredentials,
} from "./port-credentials";
import { FakeRest } from "./test-support";

const PORT = {
  companyId: "11111111-1111-4111-8111-111111111111",
  portRequestId: "22222222-2222-4222-8222-222222222222",
};

function withKeyring(): Env {
  return {
    ...completeEnv(),
    CALENDAR_TOKEN_ENCRYPTION_KEYS: JSON.stringify({ "2026:a": "A".repeat(43) }),
    CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: "2026:a",
  };
}

function withoutKeyring(): Env {
  return {
    ...completeEnv(),
    CALENDAR_TOKEN_ENCRYPTION_KEYS: undefined,
    CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: undefined,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("port credentials at rest", () => {
  it("round-trips without keeping what was typed", async () => {
    const env = withKeyring();
    const stored = await sealPortCredential(env, "pin_passcode", "4321", PORT);
    expect(isSealed(stored)).toBe(true);
    expect(stored).not.toContain("4321");
    await expect(openPortCredential(env, "pin_passcode", stored, PORT)).resolves.toBe("4321");
  });

  it("opens only in the field and transfer it was sealed for", async () => {
    const env = withKeyring();
    const stored = await sealPortCredential(env, "pin_passcode", "4321", PORT);
    await expect(openPortCredential(env, "account_number", stored, PORT)).rejects.toThrow(/decrypt|operation/i);
    await expect(
      openPortCredential(env, "pin_passcode", stored, { ...PORT, portRequestId: PORT.companyId }),
    ).rejects.toThrow(/decrypt|operation/i);
  });

  it("reads a value stored before there was a key ring", async () => {
    await expect(
      openPortCredential(withKeyring(), "account_number", "ACC-1", PORT),
    ).resolves.toBe("ACC-1");
    await expect(
      sealPortCredential(withoutKeyring(), "account_number", "ACC-1", PORT),
    ).resolves.toBe("ACC-1");
  });

  function seeded(env: Env) {
    const rest = new FakeRest(env);
    rest.table("port_requests");
    const open = rest.insert("port_requests", {
      company_id: PORT.companyId,
      status: "draft",
      account_number: "ACC-1",
      pin_passcode: null,
    });
    stubFetch(rest.route());
    return { rest, open };
  }

  it("encrypts what open transfers already hold, once", async () => {
    const env = withKeyring();
    const { rest, open } = seeded(env);
    await expect(sealStoredPortCredentials(env, getDb(env))).resolves.toBe(1);
    const stored = String(rest.rows("port_requests")[0].account_number);
    await expect(
      openPortCredential(env, "account_number", stored, {
        companyId: PORT.companyId,
        portRequestId: open.id,
      }),
    ).resolves.toBe("ACC-1");
    await expect(sealStoredPortCredentials(env, getDb(env))).resolves.toBe(0);
  });

  it("leaves them alone without a key ring", async () => {
    const env = withoutKeyring();
    const { rest } = seeded(env);
    await expect(sealStoredPortCredentials(env, getDb(env))).resolves.toBe(0);
    expect(rest.rows("port_requests")[0].account_number).toBe("ACC-1");
  });
});
