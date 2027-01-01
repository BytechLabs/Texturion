import { describe, expect, it } from "vitest";

import { isCopy, signInToken } from "./lambda";
import { restoreStep } from "./steps";
import type { Database, Databases, Step } from "./steps";

const RUN = "d3340000-0000-4000-8000-000000000001";
const COMPANY = "d3340000-0000-4000-8000-000000000002";

type Answer = (text: string, values: unknown[]) => Record<string, unknown>[];

function database(answer: Answer) {
  const asked: { text: string; values: unknown[] }[] = [];
  let ended = 0;
  const client: Database = {
    query: async (text, values = []) => {
      asked.push({ text, values });
      return { rows: answer(text, values) };
    },
    escapeLiteral: (value) => `'${value.replaceAll("'", "''")}'`,
    end: async () => {
      ended += 1;
    },
  };
  return { client, asked, ended: () => ended };
}

function job(live: Answer, copy: Answer = () => [], msLeft = () => 900_000) {
  const here = database(live);
  const there = database(copy);
  const databases: Databases = { live: async () => here.client, copy: async () => there.client, msLeft };
  return { here, there, run: async (step: Step) => restoreStep(step, databases) };
}

const refuses = (error: object): Answer => () => {
  throw Object.assign(new Error("duplicate key (email)=(dana@example.com)"), error);
};

describe("signing in to the database", () => {
  it("makes the token Amazon's own signer makes", async () => {
    // From @aws-sdk/rds-signer with these keys, this host and this moment.
    const token = await signInToken("loonext.abc.us-east-2.rds.amazonaws.com", "restore_job", {
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "sample+secret/key",
      sessionToken: "IQoJb3+/=x//abc+",
      region: "us-east-2",
    }, "20270101T130101Z");
    const asked = new URL(`https://${token}`);
    expect(asked.host).toBe("loonext.abc.us-east-2.rds.amazonaws.com:5432");
    expect(Object.fromEntries(asked.searchParams)).toEqual({
      Action: "connect",
      DBUser: "restore_job",
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": "AKIDEXAMPLE/20270101/us-east-2/rds-db/aws4_request",
      "X-Amz-Date": "20270101T130101Z",
      "X-Amz-Expires": "900",
      "X-Amz-Security-Token": "IQoJb3+/=x//abc+",
      "X-Amz-Signature": "6012b81f97a50201ea4e5e7635bcc974007a45bdbeb689dc89c25a81129d9c0a",
      "X-Amz-SignedHeaders": "host",
    });
  });

  it("is the owner only on a copy", () => {
    expect(isCopy(`loonext-restore-${RUN}.abc123.us-east-2.rds.amazonaws.com`)).toBe(true);
    for (const host of [
      "loonext.abc123.us-east-2.rds.amazonaws.com",
      "loonext-restored.abc123.us-east-2.rds.amazonaws.com",
      `loonext-restore-${RUN}.abc123.us-east-2.rds.amazonaws.com.example.com`,
      `example.com/loonext-restore-${RUN}.abc123.us-east-2.rds.amazonaws.com`,
    ]) expect(isCopy(host), host).toBe(false);
  });
});

describe("the steps of a restore", () => {
  const tables: Answer = (text) =>
    text.includes("to_read") ? [{ company_id: COMPANY, table_name: "contacts" }, { company_id: COMPANY, table_name: "messages" }] : [];

  it("carries every row as Postgres wrote it", async () => {
    const pages: Record<string, unknown>[][] = [[{ key: 'a"1', record: '{"big": 90071992547409931}' }], []];
    const { here, run } = job(tables, (text) => (text.startsWith("fetch") ? (pages.shift() ?? []) : []));
    await expect(run({ step: "read", run: RUN, host: "x" })).resolves.toEqual({ done: true });
    expect(here.asked.filter(({ text }) => text.includes("restore.take")).map(({ values }) => values)).toEqual([
      [RUN, "contacts", String.raw`[{"key":"a\"1","record":{"big": 90071992547409931}}]`],
    ]);
    expect(here.ended()).toBe(1);
  });

  it("says how far it came when the time is up, and goes on from there", async () => {
    let left = 900_000;
    const page = Array.from({ length: 5000 }, (_, n) => ({ key: `k${String(n).padStart(5, "0")}'`, record: "{}" }));
    const first = job(tables, (text) => {
      if (!text.startsWith("fetch")) return [];
      left = 1000;
      return page;
    }, () => left);
    await expect(first.run({ step: "read", run: RUN, host: "x" })).resolves.toEqual({ done: false, table: "contacts", after: "k04999'" });
    const second = job(tables);
    await expect(second.run({ step: "read", run: RUN, host: "x", table: "contacts", after: "k04999'" })).resolves.toEqual({ done: true });
    const opened = second.there.asked.filter(({ text }) => text.startsWith("declare")).map(({ text }) => text);
    expect(opened).toHaveLength(2);
    expect(opened[0]).toContain("'contacts', 'k04999''')");
    expect(opened[1]).toContain("'messages', null)");
  });

  it("builds an index in one go on the copy, and keeps the text as it was", async () => {
    const body = "-- an index concurrently\ncreate index concurrently a on b (c);";
    const { here, there, run } = job(
      (text) => (text.includes("migrations_missing") ? [{ file: "2_b.sql", body }] : []),
      (text) => (text.includes("version()") ? [{ version: "2 2_b.sql" }] : (text.startsWith("select file") ? [{ file: "1_a.sql" }] : [])),
    );
    await expect(run({ step: "catch_up", run: RUN, host: "x" })).resolves.toEqual({ done: true });
    expect(there.asked.map(({ text }) => text)).toEqual([
      "alter table migrations.applied add column if not exists text text",
      "select file from migrations.applied",
      "begin",
      "-- an index concurrently\ncreate index a on b (c);",
      "insert into migrations.applied (file, text) values ($1, $2)",
      "commit",
      "discard all",
      "select restore.version() as version",
    ]);
    expect(there.asked[4]?.values).toEqual(["2_b.sql", body]);
    expect(here.asked.at(-1)?.values).toEqual([RUN, "2 2_b.sql"]);
  });

  it("tells what may be tried again from what may not, and never what a record says", async () => {
    await expect(job(refuses({ code: "40001" })).run({ step: "write", run: RUN })).rejects.toMatchObject({
      name: "TryAgainError", message: "Postgres or the network said 40001",
    });
    await expect(job(refuses({ code: "ECONNREFUSED" })).run({ step: "next", run: RUN, by: "one" })).rejects.toMatchObject({ name: "TryAgainError" });
    await expect(job(refuses({ code: "23505" })).run({ step: "write", run: RUN })).rejects.toMatchObject({
      name: "RestoreStoppedError", message: "Postgres or the network said 23505",
    });
    const release = Object.assign(new Error("restore: the copy of it has other migrations"), { code: "RS001" });
    await expect(job(() => { throw release; }).run({ step: "compare", run: RUN })).rejects.toMatchObject({ name: "OtherMigrationsError" });
    const own = Object.assign(new Error("restore: nobody approved it"), { code: "P0001" });
    await expect(job(() => { throw own; }).run({ step: "write", run: RUN })).rejects.toMatchObject({ name: "RestoreStoppedError", message: "restore: nobody approved it" });
  });

  it("answers with no record, and takes nothing but a restore's id", async () => {
    const counts = { look_again: true, counts: { contacts: { gone: 3 } } };
    await expect(job(() => [{ answer: counts }]).run({ step: "write", run: RUN })).resolves.toEqual({ look_again: true });
    await expect(job(() => [{ answer: counts }]).run({ step: "compare", run: RUN })).resolves.toEqual({});
    await expect(job(() => []).run({ step: "next", run: "x' or true", by: "one" })).rejects.toThrow("That is no restore");
    await expect(job(() => []).run({ step: "other", run: RUN } as unknown as Step)).rejects.toThrow("That is no step");
  });
});
