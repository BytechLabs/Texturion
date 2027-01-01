/**
 * Bringing one company back with the program Amazon runs (src/restore-job), against the real
 * local database: signed in as restore_job, from the first step to taking it back.
 *
 * One database stands for both here. What the copy shows is read first, and then records are
 * deleted. What a restore does to each record is proven in
 * supabase/tests/one_company_restore.test.sql.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { restoreStep } from "../src/restore-job/steps";
import type { Databases, Step } from "../src/restore-job/steps";
import { deleteCompaniesSql } from "./company-cleanup";
import { startHarness } from "./harness";
import type { Harness } from "./harness";

const COMPANY = "d3340e2e-0001-4001-8001-000000000001";
const OWNER = "d3340e2e-0002-4002-8002-000000000002";
// A new one each time, so that none is ever in the code.
const once = randomUUID();
const STAFF = "sample@support.test";
const SESSION = "restore-job-e2e-session";
const MIGRATION = "0_sample_of_the_restore_job.sql";

let h: Harness;
const serverUrl = process.env.LOONEXT_E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/** Amazon lets the database's owner switch triggers off for a moment. Supabase's local one doesn't. */
const ownerMaySkipTriggers = () => {
  if (h.sql("select rolsuper from pg_roles where rolname = current_user").trim() === "t") return;
  const container = process.env.LOONEXT_E2E_DB_CONTAINER ?? "supabase_db_Loonext";
  execFileSync("docker", ["exec", container, "psql", "-U", "supabase_admin", "-d", "postgres", "-c",
    "grant set on parameter session_replication_role to postgres"]);
};

const cleanup = () => {
  h.sql(`
    delete from restore.runs where company_id = '${COMPANY}';
    delete from migrations.applied where file = '${MIGRATION}';
    ${deleteCompaniesSql([COMPANY])}
    delete from auth.users where id = '${OWNER}';
    delete from support.staff where email = '${STAFF}';
  `);
};

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  return client;
}

const databases: Databases = {
  live: async () => {
    const url = new URL(serverUrl);
    url.username = "restore_job";
    url.password = once;
    return connect(url.toString());
  },
  copy: async () => connect(serverUrl),
  msLeft: () => 900_000,
};

const step = async (event: Step) => restoreStep(event, databases);
const names = () => h.sql(`select string_agg(name, ',' order by name) from public.contacts where company_id = '${COMPANY}'`).trim();

beforeAll(async () => {
  h = await startHarness();
  ownerMaySkipTriggers();
  h.sql(`
    alter role restore_job login password '${once}';
    create schema if not exists migrations;
    create table if not exists migrations.applied (file text primary key, applied_at timestamptz not null default now(), text text);
  `);
  cleanup();
  h.sql(`
    insert into migrations.applied (file, text) values ('${MIGRATION}', 'select 1;');
    ${h.seedUserSql(OWNER, `${h.runId}-owner@restore-job.test`, "Sample Owner")}
    insert into public.companies (id, name, owner_user_id, country, requested_area_code, subscription_status, plan, aup_accepted_at)
    values ('${COMPANY}', 'Sample Plumbing', '${OWNER}', 'US', '212', 'active', 'pro', now());
    insert into public.company_members (company_id, user_id, role) values ('${COMPANY}', '${OWNER}', 'owner');
    update auth.users set created_at = now() - interval '30 days' where id = '${OWNER}';
    update public.companies set created_at = now() - interval '30 days' where id = '${COMPANY}';
    update public.workspace_leaders set since = now() - interval '30 days' where company_id = '${COMPANY}';
    insert into support.staff (email) values ('${STAFF}');
    insert into support.passkeys (id, staff_email, public_key) values ('${SESSION}', '${STAFF}', 'none');
    insert into support.sessions (token_hash, staff_email, passkey_id) values ('${SESSION}', '${STAFF}', '${SESSION}');
    insert into public.contacts (company_id, phone_e164, name)
    values ('${COMPANY}', '+12125550101', 'Sample One'), ('${COMPANY}', '+12125550102', 'Sample Two');
  `);
});

afterAll(async () => {
  cleanup();
  h.sql("alter role restore_job nologin password null");
  await h.close();
});

describe("the job that brings a company back", () => {
  it("reads, compares, writes what somebody approved, and takes it back", async () => {
    const request = h.sql(`
      select support.ask('${SESSION}', '${COMPANY}', '${OWNER}', 'owner@restore-job.test', null, now() - interval '1 hour', 'e2e')
    `).trim();
    for (const proof of ["card", "number"]) {
      h.sql(`select support.record_proof('${SESSION}', '${request}', '${proof}', 'e2e')`);
    }
    h.sql(`select support.lock('${SESSION}', '${request}', 'e2e')`);
    const run = h.sql(`select support.preview('${SESSION}', '${request}', now() - interval '2 hours', 'e2e')`).trim();
    // What goes missing below counts as gone before the lock.
    h.sql(`update restore.runs set locked_at = now() + interval '1 hour' where id = '${run}'`);
    const next = (await step({ step: "next", run, by: "e2e" })) as { do: string; back_to: string };
    expect(next.do).toBe("open");
    await step({ step: "opened", run, at: next.back_to });
    await expect(step({ step: "catch_up", run, host: "copy" })).resolves.toEqual({ done: true });
    await expect(step({ step: "read", run, host: "copy" })).resolves.toEqual({ done: true });
    h.sql(`delete from public.contacts where company_id = '${COMPANY}' and name = 'Sample Two'`);
    await step({ step: "compare", run });
    await step({ step: "ended", run });

    await expect(step({ step: "write", run })).rejects.toThrow("restore: nobody approved");
    h.sql(`select support.approve('${SESSION}', '${request}', (select counts from restore.runs where id = '${run}'), 'e2e')`);
    await expect(step({ step: "next", run, by: "e2e" })).resolves.toMatchObject({ do: "write" });
    await expect(step({ step: "write", run })).resolves.toEqual({ look_again: false });
    await step({ step: "ended", run });
    expect(names()).toBe("Sample One,Sample Two");

    h.sql(`select support.take_back('${SESSION}', '${request}', 'e2e')`);
    await expect(step({ step: "next", run, by: "e2e" })).resolves.toMatchObject({ do: "take_back" });
    await step({ step: "take_back", run });
    await step({ step: "ended", run });
    expect(names()).toBe("Sample One");
  });
});
