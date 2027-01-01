/**
 * [D334] Practises a restore on a made-up company (docs/RESTORE.md, "Practise").
 *
 *   bash scripts/amazon/build.sh <commit> practise-restore --step make --apply
 *   bash scripts/amazon/build.sh <commit> practise-restore --step break --company <id> --apply
 *   bash scripts/amazon/build.sh <commit> practise-restore --step look --company <id>
 *   … --step old-values, approve, take-back and tidy, each with --company <id> --apply
 *
 * It goes through the same functions as the support portal, signed in as somebody who only
 * exists inside one transaction. Every step but `make` first checks that the company is one of
 * ours: its name, and an owner whose address is Amazon's test address with its own id in it.
 * So it can't reach a customer's.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { announceTarget, fail, parseArgs } from "./lib.mjs";

const NAME = "Practice Plumbing";
const STAFF = "practice@support.invalid";
const WHY = "Practising a restore on a made-up company";
/** Amazon takes emails to this address and throws them away. */
const ownerOf = (company) => `success+${company}@simulator.amazonses.com`;

function sql(text) {
  try {
    return execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-1", "-f", "-"], {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "inherit"],
    }).trim();
  } catch {
    // psql said why, just above.
    return process.exit(1);
  }
}

const { step, company, apply } = parseArgs();

/** One step of the portal, signed in for as long as the transaction lasts. */
function asSupport(work) {
  const once = randomUUID();
  return sql(`
    insert into support.staff (email) values ('${STAFF}') on conflict (email) do update set left_at = null;
    insert into support.passkeys (id, staff_email, public_key) values ('${once}', '${STAFF}', 'none');
    insert into support.sessions (token_hash, staff_email, passkey_id) values ('${once}', '${STAFF}', '${once}');
    ${work(`'${once}'`)}
    delete from support.passkeys where staff_email = '${STAFF}';
    update support.staff set left_at = now() where email = '${STAFF}';
  `);
}

const request = `(select q.id from support.requests q where q.company_id = '${company}' and q.state = 'open')`;
const run = `(select r.id from restore.runs r where r.company_id = '${company}' order by r.created_at desc limit 1)`;

/** How many records each table holds of it, and what they say. Times of change don't count. */
const HOLDS = `
  select t.name || ': ' || x.records || '  ' || x.says from restore.tables t
   cross join lateral (
     select count(*) as records, left(md5(string_agg((r.record - 'updated_at')::text, ',' order by r.key)), 8) as says
       from restore.rows_of('${company}', t.name) r) x
   where t.how = 'back' and x.records > 0 order by t.name;`;

const STEPS = {
  make() {
    const id = randomUUID();
    const [owner, number, photo] = [randomUUID(), randomUUID(), randomUUID()];
    const file = `${id}/${photo}.txt`;
    // It has been there for a month, because only somebody who ran it before gets it back.
    sql(`
      insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
          email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change,
          email_change_token_current, phone_change, phone_change_token, reauthentication_token)
      values ('00000000-0000-0000-0000-000000000000', '${owner}', 'authenticated', 'authenticated', '${ownerOf(id)}',
          '{"display_name": "Sample Owner"}', '{"provider": "email", "providers": ["email"]}', now() - interval '30 days', now(),
          now() - interval '30 days', '', '', '', '', '', '', '', '');
      insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, created_at, away_message)
      values ('${id}', '${NAME}', '${owner}', 'US', '212', now(), now() - interval '30 days', 'Back at eight');
      insert into public.company_members (company_id, user_id, role) values ('${id}', '${owner}', 'owner');
      update public.workspace_leaders set since = now() - interval '30 days' where company_id = '${id}';
      -- It was given up already, so nothing asks the phone company about it.
      insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
      values ('${number}', '${id}', 'released', 'practice-${id}', 'US', null);
      insert into public.tags (company_id, name) values ('${id}', 'Warranty');
      insert into public.templates (company_id, name, body, created_by) values ('${id}', 'On the way', 'See you soon', '${owner}');
      insert into public.contacts (company_id, phone_e164, name, notes, created_by_user_id)
      select '${id}', '+1212555010' || n, 'Sample ' || n, 'Gate code ' || n, '${owner}' from generate_series(1, 5) n;
      insert into public.contact_tags (company_id, contact_id, tag_id)
      select c.company_id, c.id, t.id from public.contacts c join public.tags t using (company_id) where c.company_id = '${id}';
      insert into public.conversations (company_id, contact_id, phone_number_id)
      select c.company_id, c.id, '${number}' from public.contacts c where c.company_id = '${id}';
      insert into public.messages (company_id, conversation_id, direction, status, body)
      select v.company_id, v.id, 'inbound', 'received', 'Sample text ' || n from public.conversations v, generate_series(1, 20) n
       where v.company_id = '${id}';
      insert into public.message_attachments (message_id, company_id, storage_path, content_type, size_bytes)
      select m.id, m.company_id, '${file}', 'text/plain', 16 from public.messages m where m.company_id = '${id}' limit 1;
      insert into storage.objects (bucket_id, name, version, metadata)
      values ('mms-media', '${file}', gen_random_uuid()::text, '{"size": 16, "mimetype": "text/plain"}');
      insert into public.tasks (company_id, title, created_by_user_id, number)
      select '${id}', 'Sample task ' || n, '${owner}', n from generate_series(1, 3) n;
    `);
    console.log(`  Made ${NAME}, ${id}.\n  Put 16 bytes at loonext-files/mms-media/${file}\n  Go on with --step break after ten minutes.`);
  },

  break() {
    if (sql(`select exists (select 1 from public.company_members m where m.company_id = '${company}' and m.created_at > now() - interval '5 minutes')`) === "t") {
      fail("It is too new. A copy of a minute before this has to hold it, so wait ten minutes.");
    }
    const from = sql("select clock_timestamp()");
    sql(`
      select set_config('storage.allow_delete_query', 'true', true);
      delete from storage.objects o where o.bucket_id = 'mms-media' and starts_with(o.name, '${company}/');
      delete from public.contact_tags where company_id = '${company}';
      delete from public.message_attachments where company_id = '${company}';
      delete from public.messages where company_id = '${company}';
      delete from public.conversation_events where company_id = '${company}';
      delete from public.conversations where company_id = '${company}';
      delete from public.contacts where company_id = '${company}' and name <> 'Sample 1';
      update public.contacts set name = 'Changed by somebody else', notes = null where company_id = '${company}';
      delete from public.tasks where company_id = '${company}';
      delete from public.templates where company_id = '${company}';
    `);
    const asked = asSupport((me) => `
      select support.ask(${me}, c.id, c.owner_user_id, '${ownerOf(company)}', null, '${from}', '${WHY}') from public.companies c where c.id = '${company}';
      select support.record_proof(${me}, ${request}, k, '${WHY}') from unnest(array['card', 'number']) k;
      select support.lock(${me}, ${request}, '${WHY}');`);
    const started = asSupport((me) => `select support.preview(${me}, ${request}, '${from}'::timestamptz - interval '1 minute', '${WHY}');`);
    console.log(`  Broken and locked, request ${asked.split("\n")[0]}.
  Ask the keeper to remove its file. Once Amazon's LatestRestorableTime is past ${from}, start the state machine with
    {"request_id": "${started.trim()}"}`);
  },

  look() {
    console.log(sql(`
      select 'run ' || r.id || ': ' || r.state || ', back to ' || r.back_to || coalesce(', working since ' || r.working_since, '') || coalesce(', PROBLEM ' || r.problem, '') || E'\\n' || coalesce(jsonb_pretty(r.counts), 'no numbers yet')
        from restore.runs r where r.id = ${run};
      select 'emails and files: ' || string_agg(w.kind || ' ' || coalesce(w.details->>'template', w.details->>'found', '') || case when w.done_at is null then ' waits' else ' done' end, ', ' order by w.id)
        from support.work w join support.requests q on q.id = w.request_id where q.company_id = '${company}';
      ${HOLDS}`));
  },

  "old-values"() {
    asSupport((me) => `select support.use_old_values(${me}, ${request}, true, '${WHY}');`);
    console.log("  Start the state machine again with the same input, and look at the new numbers.");
  },

  approve() {
    asSupport((me) => `select support.approve(${me}, ${request}, (select r.counts from restore.runs r where r.id = ${run}), '${WHY}');`);
    console.log("  Approved. Start the state machine again with the same input.");
  },

  "take-back"() {
    asSupport((me) => `select support.take_back(${me}, ${request}, '${WHY}');`);
    console.log("  Asked to take it back. Start the state machine again with the same input.");
  },

  tidy() {
    asSupport((me) => `select support.drop_request(${me}, q.id, '${WHY}') from support.requests q where q.company_id = '${company}' and q.state = 'open';`);
    sql(`update public.companies set deleted_at = now(), purge_after = now() where id = '${company}';`);
    console.log("  Closed. The daily clean-up erases it.");
  },
};

if (!Object.hasOwn(STEPS, step ?? "")) fail(`--step is one of ${Object.keys(STEPS).join(", ")}.`);
if (step !== "make") {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(company ?? "")) fail("--company <id> is required.");
  const isOurs = sql(`
    select exists (select 1 from public.companies c join auth.users u on u.id = c.owner_user_id
      where c.id = '${company}' and c.name = '${NAME}' and u.email = '${ownerOf(company)}')`);
  if (isOurs !== "t") fail("That is no practice company, so this leaves it alone.");
}
announceTarget(apply === true, step === "look");
if (apply === true || step === "look") STEPS[step]();
else console.log(`  Would do "${step}". Re-run with --apply.`);
