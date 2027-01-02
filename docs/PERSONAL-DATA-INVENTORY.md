# Where personal data lives (#340)

**Status: CURRENT DIRECTION (#323).** Describes how the product works today. Where it disagrees with `docs/DECISIONS.md`, that file wins.

This exists because `contact_messages` was found by listing all the tables and
noticing one nobody had thought about. There was no reason to assume it was the
only one, and it was not.

**Every table is classified.** A new table added without a line here fails CI
(`supabase/tests/personal_data_inventory.test.sql`) — because the failure mode
of every inventory document is that it silently stops being true, and a stale
inventory is worse than none: it answers an access request confidently and
wrongly.

**Serves #227** (what deletion must cover), **#284** (what retention applies
to), and **#318** (the per-data-class location map).

> **Not to be confused with `docs/DATA-INVENTORY.md`**, which answers a
> different question and is the one the store declarations are filled from.
> That document covers **what leaves the device**, by data class, for the App
> Store and Play forms. This one covers **which table holds what, server-side**,
> for an access, deletion or retention question. A feature can change one
> without changing the other, so they are kept apart on purpose — but if you are
> adding a data class rather than a table, start there.

---

## The two people whose data we hold

The distinction runs through everything below and decides who can ask us for
what:

- **A USER** — a member of a workspace. They have an account, they agreed to
  our terms, and deletion is self-serve.
- **A CONTACT** — the customer's customer. A homeowner who texted a plumber.
  **They never agreed to anything with us**, they have no account, and their
  data belongs to the business, which controls it. We route their requests to
  that business.
- Plus **PROSPECTS** — people who filled in the contact form and never became
  either. They were the gap this inventory came from.

---

## Phone workspace startup cache

The phone stores one successful `/v1/me` workspace response for the signed-in
member. It includes the member profile, memberships, workspace settings and
visible business numbers. Android encrypts the response with Android Keystore
and stores it in DataStore, which is excluded from backup and device transfer.
iOS uses a device-only Keychain item available while unlocked. App Lock
controls access to the workspace screens. Sign-out, Hand over phone, account
changes and authorization refusals clear the saved response.

For You, the default inbox and task lists, and recently opened threads and
tasks can also retain their last successful responses. These can contain
customer names, addresses, text, task notes and attachment metadata. The disk
cache holds up to 5 MiB and evicts the least recently accessed responses first.
Android stores encrypted files in its no-backup directory. iOS uses a device-only
Keychain key and encrypted, backup-excluded files readable while unlocked.
Entries are scoped to the member and workspace. Ending the session or handing
over the phone clears the cache. Authorization and missing-record responses
discard the eligible saved response.

## What Lou keeps for itself

Lou's own tables are in the schema `lou_private`, which no signed-in role can
enter. Only the server's functions reach them.

- **Proposals.** A change Lou proposed, kept until the person it was written
  for presses: the request as the app's own route would take it, and what the
  record held before. It can hold a customer's words, such as a text to them or
  a task's title. A proposal is removed 30 days after it was written, by a
  daily job. All of a workspace's proposals are removed at once when one of its
  customers is erased, and when the workspace closes. When a record is deleted
  for good, from the Trash by hand or after its 30 days there, every proposal
  written while its words could still be read is removed: up to when the
  record went to the Trash, and up to now where a copy of its words stayed in
  view, in a task made from it, a repeat of that task or the conversation's
  summary. A workspace under a legal hold keeps its proposals until
  the hold is lifted. Proposals are not in a workspace export: what a person
  confirmed is in the records it changed.
- **Spend and questions under way.** A count of requests and cost for each
  workspace and day, and one row for each question being answered, with the
  member who asked. No customer data. Removed with the workspace.
- **Signing keys.** No personal data.

## 1. Contact data — the customer's customer

The most sensitive category, because the person never chose us.

| Table | Holds | Retention |
|---|---|---|
| `contacts` | name, phone, **address**, free-text notes. A merged contact records its original primary number and the field values needed to undo the merge. | Contact Trash expires after 30 days and clears profile details, including additional numbers and addresses. Customer erasure also clears linked content and merge history, and records a receipt with dates and counts. The primary number and consent evidence remain. Workspace closure purges the contact row after 30 days. |
| `messages` | **message bodies**, both directions, plus the emoji and target message ID for a carrier reaction, and the **phone numbers** of everybody else a received text went to | Life of the workspace; purged 30 days after closure |
| `conversations` | phone-number link, timings | Same |
| `conversation_events` | who did what to a thread | Same |
| `conversation_snoozes` | which member deferred which thread, until when, and a short note THEY wrote (#293). No customer data — the note is a crew member's own words about their own work | Same |
| `conversation_member_prefs` | which member muted or followed which thread, and until when (#694). No customer data; it names a member and a conversation | Same. Cascades with the conversation, so the workspace purge reaches it |
| `conversation_summaries` | **a paraphrase of the customer's own messages** (#247) — the cached thread catch-up, plus the id of the message each line was drawn from. Same class as `messages` and deliberately not a weaker one: a summary of what somebody said is a statement about that person, and Canada's Criminal Code s.183 treats "the substance, meaning or purport" of a communication as the communication. Every line is a quotation from the thread by construction, so an erasure that reached the messages and left this behind would leave the words in the workspace under a different table name | Same as `messages`. Overwritten on every new message, cascades away with the message it was written from, and purged with the workspace |
| `saved_views` | a member's own list filters under a name THEY wrote (#280). The filters can name a teammate (assignee) or a tag; no customer data | Same |
| `scheduled_messages` | **an unsent message body** addressed to a contact (#233), plus who wrote it and whose clock it was timed against | Same as `messages`, and it must be purged with the workspace for a second reason: a row that outlives closure would fire a text into a number that has since been released, from a business that no longer exists |
| `contacts.custom_fields` | **whatever the workspace defined** (#291) — equipment serials, gate codes, site notes. Declared as CONTACT data, the same class as a name: covered by the same retention, export and erasure. The product tells owners not to store payment, government-ID or health data there, because a text column cannot enforce it | With the contact |
| `contacts.custom_values` | a search projection of the VALUES in `custom_fields` (#291), derived and never written directly. No new personal data — it holds nothing the row does not already carry, and it goes with the contact on erasure and export because it is a column on that row | With the contact |
| `contact_field_defs` | a workspace's own field NAMES (#291). No customer data — it is configuration, recorded here because "none" is an answer that has to be written down | Life of the workspace |
| `contact_tags` | **which workspace tags a customer carries** (#695) — "warranty", "property manager". A label on a person, so contact data, even though the tag names are the workspace's own words | Deleted with the contact (FK cascade); a tag deleted or merged takes its links with it |
| `contact_phones` | **a customer's other numbers** (#291) — the landline, the second person in the household, the site cell. The same class of personal data as the primary number on `contacts`, and matched against inbound webhooks, so it is stored in E.164 like every other number | Deleted with the contact (FK cascade) |
| `contact_addresses` | **where a customer lives or has property** (#291), one row per address. The most sensitive field in the record after the phone number, and now plural — a property manager's forty buildings are forty addresses | Deleted with the contact (FK cascade), so erasure and export reach them through the contact they belong to |
| `job_ratings` | **a customer's rating of a finished job** (#313), and which member it was attributed to. No free text — the answer is a digit | Same as `messages`: it is a statement by the customer about a visit to their home, so an export and an erasure both have to carry it |
| `appointment_reminder_rules` | the workspace's own reminder wording and how far before a job it goes (#237). No customer data — the body is a template written by a member | Same as `templates`: it must be purged with the workspace, because a rule that outlives closure is the wording for a text from a business that no longer exists |
| `attachments`, `message_attachments` | file names, and the objects in Storage | Same. A deleted file waits in the Trash for 30 days, then the row and the object are erased and a locked copy of the object is kept for 90 days (D312); other soft-deleted objects are reclaimed by sweep |
| `calls` | **caller name (CNAM)**, voicemail audio path, **voicemail transcript** | Same |
| `call_member_legs` | which member took which leg | Same |
| `conversation_unread_basis` | two timestamps and one sender id per conversation: when the newest undeleted message arrived and who sent it, and the newest one by somebody else (#698). References and times only. No message text, no number, no name | Life of the conversation (FK cascade); purged with the workspace |
| `opt_outs` | phone number | **Outlives the workspace.** A do-not-text record belongs to the person who sent the STOP, not the business that received it |
| `blocked_senders` | phone number, plus a free-text reason a member typed (#250) | Life of the workspace; purged with it. Deliberately NOT like `opt_outs`: a block is one business refusing one number, which says nothing about what any other business may do, so it must not outlive the workspace that made it |
| `contact_consent_events` | consent attestations, stripped | **3 years**, names and message contents removed — CASL requires the record, not the content |
| `tasks` | free-text description, **checklist**, **job address**, and whether newer tasks were created through the app or public API | The Trash sweep clears the description, checklist and address 30 days after task deletion, unless the workspace is on legal hold. Workspace closure purges the row. |
| `task_events` | the previous and new **title, description, job address**, assignee and times of one task, with the member who changed it (#689) | Life of the task; deleted with it and purged with the workspace |
| `record_activity` | one row per event on a contact, task, conversation or call: who did it, when, and a link to the source. Field edits hold the field **before and after** (name, email, address, notes, task title), never a message body (#714) | Life of the workspace. Purging a contact or task clears the old and new field values from its edit events. Workspace closure purges the activity rows. |
| `task_comments` | the free text a member typed about a task, and the author; files on a comment are `attachments` rows (#689) | The Trash sweep purges comments after 30 days and when it purges their task, unless the workspace is on legal hold. Workspace closure purges the row. |
| `task_series` | the **title, description, checklist and job address** a repeating job copies into each new occurrence, the contact and conversation it is linked to, and who set it up (#693). Trash expiry stops a series made from deleted content and blanks the copy | Life of the repeat; purged with the workspace |
| `task_tags` | which workspace tags ("warranty", "parts needed") a task carries. References only (#693) | Life of the task (FK cascade); purged with the workspace |
| `task_subscribers`, `task_notify_windows` | which member follows which task, and when a push about a task last went to a member (#689 D). References only — no task text, no customer data | Life of the task (FK cascade); purged with the workspace; a member's rows go with their account |
| `task_assignees` | which members are on a task (#689 C): the member, who added them and when. References only, no task text and no customer data. `tasks.assigned_user_id` is the first of them | Life of the task (FK cascade); purged with the workspace; a member's rows go with their account |
| `member_time_off` | which days a teammate is away and who said so. No reason is asked for or kept | Foreign keys cascade when the membership is erased, including during workspace purge |
| `task_schedule_blocks` | assignee, appointment times and a hash of the confirmed service address. The linked task holds the address and customer availability | Cleared when the task is purged. Foreign keys cascade when the task or membership is erased, including during workspace purge |
| `visit_offers` | the two or three times a customer was texted for a visit, which one they answered with, who offered them and who would go (D277). Ids and times, with the words of the text that confirms each time. No phone number, name or address beyond the business's own | Life of the task, the conversation and the text that carried them (FK cascade), whichever ends first; purged with the workspace |
| `front_desk_runs` | one round of the front desk's questions (D301): the customer's phone number, the conversation, which kind of question was asked last and when. No words of theirs: those are the messages themselves | 31 days, then deleted; deleted at once when the customer is erased; purged with the workspace |
| `record_references` | where a note, a task description or a task comment points at a task, a contact or a conversation (#690): the source, the target, who wrote it and when. Ids only; the words stay in the note, description or comment | Life of the source and of the target (FK cascade); purged with the workspace |
| `task_links` | which task blocks or is the parent of which (#690): two task ids, who linked them and when. References only | Life of either task (FK cascade); purged with the workspace |
| `task_counters` | the last task number handed out per workspace (#690). A number and a workspace id, no customer data | Life of the workspace; purged with it |
| `task_calendar_links` | the task title and exact agreed/provider scheduling fields for one mapped calendar occurrence; description equality is a **SHA-256 hash**, never another plaintext copy (#245/D137) | Life of the mapping; purged with the workspace. Attention snapshots survive only so a person can resolve a conflict without either edit being destroyed |
| `calendar_outbox` | the same task scheduling snapshot while a provider write is pending, plus lease/error metadata. No plaintext description (#245/D137) | Completed attempts remain as operational evidence until workspace teardown; live attempts are cancelled on disconnect/replacement |
| `calendar_reminder_replans` | task and requesting-member references plus retry/lease/error metadata for route-driven reminder replanning; no reminder body or calendar snapshot (#245/D137) | Completed attempts remain as operational evidence until workspace teardown; live attempts are cancelled when the task is cancelled or during workspace teardown |
| `calendar_attention_notices` | Workspace and calendar link IDs for pending schedule decision pushes (#806) | Deleted when claimed for delivery. Link and workspace deletion cascade to pending notices |
| `calendar_visit_events` | the times of a booked visit, the provider's event id and a hash of what was written, for one connected calendar (D221). No title, address or description | Until the event leaves the calendar, or the calendar is disconnected; purged with the workspace |
| `calendar_visit_syncs` | workspace and calendar connection ids for visits waiting to be compared, plus retry and lease details (D221) | Deleted once the calendar is up to date |
| `number_port_outs`, `text_enablement_orders` | phone numbers | Life of the workspace |

Web and Android request map tiles from the OpenStreetMap Foundation. The map uses saved coordinates. Automatic lookup of contact and task street addresses is paused.

## 2. User data — our own customers

| Table | Holds | Retention |
|---|---|---|
| `profiles` | display name | Life of the account; self-serve deletion |
| `company_members` | membership, role | Same |
| `invites` | **email** of somebody not yet a user, or the **name** the inviter gave a link, whose email is added when somebody joins with it | Life of the workspace |
| `user_sessions` | **IP-derived city/region/country**, user agent, app version | Pruned 90 days after the session ends (#236) |
| `former_sign_in_emails` | the **email** somebody signed in with before they changed it (D331) | 97 days, as long as a copy of the database goes back and a week more, so that somebody can prove an account was theirs (D337). Swept daily by `job:prune-not-me-links`. Deleted at once with the account |
| `push_subscriptions`, `device_push_tokens` | endpoint, **user agent**, token, **device language** (#228) | Removed with the session; dead rows pruned on send |
| `calendar_feed_tokens` | a **hash** of the subscription credential — never the token — plus who it belongs to and when it was last polled (#245) | Lives until the member rotates or revokes it, which is the point: a calendar subscription that expired on a schedule would silently stop updating somebody's week. Rotation revokes the old row rather than editing it, so the audit of what was live when survives. Goes with the workspace in the teardown |
| `calendar_connections` | which member connected which provider account/calendar, provider cursor/liveness, the refresh credential as AES-GCM **ciphertext + IV + key version** — never plaintext — bounded content-free timestamps/count/window for true conflicts in the preceding 7 days, and content-free one-time owner-disclosure lease/retry metadata (#245/D137) | One live connection per member/workspace. In-place reauthorization retains the row; final revocation wipes encrypted credential fields immediately; for Google a copy waits in `calendar_grant_revocations` until the access is given back. A cleanup-failure tombstone remains long enough to deliver its owner disclosure; all tombstone/sync/rate evidence goes with workspace teardown |
| `calendar_grant_revocations` | the encrypted Google refresh credential (AES-GCM ciphertext, IV, key version) of a calendar that was disconnected, with retry times. Nothing else (#245) | Until Google confirms the access has ended, or about three days of tries. Deleted at once if the same account is connected again. Goes with its connection |
| `oauth_states` | member/provider, a one-use state **hash**, and the PKCE verifier as AES-GCM ciphertext (#245) | Minutes: consumed once or expired. Also purged with the workspace so an abandoned flow cannot outlive it |
| `member_telephony_credentials` | SIP username | Life of the membership |
| `notification_prefs`, `notification_reads`, `notification_read_items` | per-user settings and read state | Life of the membership |
| `mfa_recovery_codes` | hashed codes only | Life of the account |
| `second_factor_notices` | the id of an authenticator, when it was first seen working and when its owner was emailed about it | Until the authenticator is removed |
| `mfa_recovery_attempts` | attempt counts for the brute-force floor | Rolling window |
| `audit_log` | actor, **actor IP**, action | **12 months** (#231), then pruned |
| `on_call_shifts` | **which member was holding the phone, and when** (#244) — a record of one person's working hours, which is employment data rather than a preference | Life of the workspace; deleted with the member |
| `alert_escalations` | **which member was paged and which one claimed it** (#244), the conversation reference and the carrier session ID for a missed call (#794) | Life of the workspace; the user columns null out with the member |
| `pending_notifications` | **Which member is owed a notification about which thread**, plus its category and delivery time. Stores a conversation reference while waiting for a batch, the end of quiet hours, or the daily summary. | The summary deletes held alerts when it claims them. Batch workers lease alerts for up to three minutes and delete them before dispatch. |
| `cancellation_reasons` | **which member said the workspace was leaving, and what they wrote** (#277). `detail` is free text somebody typed while annoyed, which is the most candid thing in the database and can name a person, a competitor or a price. Classified here rather than under business data for that reason: the row is attributable to the member who wrote it | Life of the workspace; the user column nulls out with the member |

## 3. Business data — the workspace itself

| Table | Holds | Retention |
|---|---|---|
| `companies` | business name, country, **CNAM display name**, away/greeting copy, Stripe ids (including a pending downgrade schedule), checkout reminder timestamp and recent invite-attempt timestamps without addresses, response-time baseline dates and aggregate counts | Life of the workspace |
| `messaging_registrations` | legal name, address, EIN or BN for standard brands, OTP mobile for sole proprietors | Identity fields cleared at **30 days** for signups that never paid (#381) |
| `port_requests` | **auth person name**, billing phone, losing-carrier account number and transfer PIN | Credentials cleared when the port completes or is cancelled |
| `phone_numbers`, `number_access`, `number_health` | the numbers and who may use them | Life of the workspace |
| `company_ai_settings` | business description | Life of the workspace |
| `templates`, `tags` | copy the business wrote | Life of the workspace |
| `voicemail_greetings` | an **audio recording of a crew member's voice** (#309), plus the `created_by` user id. The speaker is one of OUR users, never a contact — a greeting is the business introducing itself, which is why it carries none of the consent weight a customer's voicemail does. It is still someone's voice: a recording identifies a person more directly than their name does, so it is listed here rather than under "no personal data" | Life of the workspace; the row cascades on closure and the audio object is purged with the bucket |
| `stripe_connect_accounts` | the workspace's Stripe **account id**, its country and Stripe's own onboarding flags — and NOT the bank details, the legal name, the date of birth or the ID documents behind them, which is the whole point of the D133 Express decision: Stripe collects and holds those, we mirror only the answers. `requirements_due` is a list of Stripe requirement IDENTIFIERS (`individual.verification.document`), never the values (#224) | Life of the workspace; the row cascades on closure. The Stripe ACCOUNT is deliberately not deleted with it — it is the business's own legal entity, with payout history they are required to keep |
| `quotes` | Amount, currency, expiry, work description, acceptance name (`decided_by_name`), and the crew's reason for recording a declined quote (`decline_reason`). The quote belongs to a conversation and contact. | Customer erasure clears the description, acceptance name and decline reason. Workspace purge removes the row via `purge_workspace_step`. |
| `payment_requests` | an amount, a currency, and **what the money is for in the business's own words**, joined to the conversation and contact it was sent into (#224). The description is free text a crew member typed and can name a person or a place — "Deposit, Mrs Ellis, 14 Alder Rd" — so it is listed here rather than under "no personal data". No card details, no bank details, no customer name of its own | Life of the workspace; erased with it, and named in `purge_workspace_step` |
| `lead_sources` | the owner's own words for where their customers come from — "Truck", "Yard sign", "Neighbour" — plus the `created_by` user id (#301). The NAMES are the business's marketing vocabulary and describe nobody; the attribution they carry sits on `conversations`, which is already listed, and says which of the owner's own channels a contact arrived through rather than anything about the contact themselves | Life of the workspace; cascades on closure |

## 4. Prospect data — neither user nor contact

**The category this inventory came from.**

| Table | Holds | Retention |
|---|---|---|
| `contact_messages` | name, **email**, company, message, **IP** | **IP at 30 days**, whole row at **1 year** (#340). Erasure: `scripts/ops/erase-contact.mjs` — no account required |
| `widget_verifications` | **the visitor's mobile number**, **IP**, and a code **hash** — never the code (#232/D124) | **Whole row at 30 days**, `api_prune_widget_verifications`. Deliberately far shorter than `contact_messages`' year: a contact submission is a message somebody meant to send and may reference later, while this is a machine artifact nobody will ever ask about, kept only for a few days of abuse forensics. Goes with the workspace in the teardown |
| `marketing_contacts` | **email**, the consent timestamp, the surface and language it was given in, and **the exact words agreed to** | **Unsubscribed rows at 30 days**; a consent that never produced a send at **1 year**. A LIVE consent is kept while it is the basis for sends — deleting it while still mailing somebody is worse than never recording it (#312) |
| `marketing_claim_days` | the **network** a comparison-form request came from (an IPv4 address, or the /64 of an IPv6 one) and how many it made that day | **The day.** The next request deletes earlier days |

**One asymmetry in §4 worth stating out loud, because it looks like an oversight
and is not.** An unsubscribed `marketing_contacts` row loses its plaintext at 30
days, but the matching `email_suppressions` entry (§5) is kept **indefinitely**.
That is deliberate: you cannot honour "never email me again" without remembering
who asked. Forgetting the address to be tidy would let the next capture re-add
them, which is the opposite of respecting the request.

## 5. Operational data with an identifier attached

Not obviously personal, and worth naming precisely because that is how a table
gets overlooked.

| Table | Personal element | Retention |
|---|---|---|
| `email_events`, `email_suppressions` | **recipient email** | Events go after two years, and hold no subject. Suppressions outlive by design: they are how we stop mailing somebody who bounced or complained |
| `email_ledger` | an email **key**, not the address | Rolling |
| `email_sends` | a **hash** of an email's key and its address, and the email service's id (D266) | One day, then deleted with the next such email |
| `restore.rows` | everything one company had, read from a copy of the database while it is being restored (D334). Nobody's sign-in reaches it, the server's included | Seven days after the restore, 30 days after it was read if it was never used, and never after the day it shows is 90 days ago |
| `support.requests`, `support.links`, `support.objections`, `support.proofs`, `support.work` | who wrote to us that they lost a workspace: **their emails**, which proofs they gave and never what the proof was, who objected, and the emails that go out about it (D337). Only the support portal's own functions reach it | 97 days after it started or after the workspace was given back, whichever is later. Deleted at once with the workspace or the account |
| `support.untold` | which workspace somebody in support looked at, until its activity log says so (D337) | Three days at most |
| `support.log` | what somebody in support did and why, with the **email** of who did it and what they searched for (D337) | Two years. Nobody can change it before that |
| `support.staff`, `support.passkeys`, `support.passkey_links`, `support.challenges`, `support.sessions` | the **email** of who works in support, and how they sign in | Until they leave. Sign-ins go after 30 days |
| `waiting_emails` | an email Amazon refused, as it goes out: **recipient email**, subject and text (D304) | Deleted once it is sent, and after three days at the latest |
| `public_link_access` | **country only**, deliberately never the IP (#335) | 30 days, swept daily by `job:prune-public-link-access` — `apps/api/src/crons/retention-prunes.ts`. The window was published here while the SQL that enforces it had no caller (#581); the number was always right, the sweep is what makes the row true |
| `public_links` | token **hash** only, never the token | Life of the linked object |
| `webhook_events` | provider payloads, which **contain message bodies and numbers** | Processed and abandoned events older than 30 days are pruned daily |
| `webhook_deliveries` | the payloads we send OUT, which **contain message bodies, numbers and contact names** — the same class as `webhook_events`, copied into a second table (#243) | **30 days**, `api_prune_webhook_deliveries`, swept daily. The payload is kept rather than rebuilt so a redelivery re-sends the event as it was; that is a real requirement and it is also why this row needed a retention answer rather than inheriting one. Goes with the workspace in the teardown |
| `webhook_disable_emails` | workspace and audit IDs, creation time and delivery lease | Deleted after delivery, at 23 hours, or when the audit row is purged during workspace erasure |
| `state_transition_outbox` | Workspace and record IDs, machine, states, cause, event time and delivery lease | Deleted after delivery, after one day, or during workspace erasure |
| `webhook_endpoints` | a **URL** the business chose, its **signing secret** (encrypted by the Worker when `CALENDAR_TOKEN_ENCRYPTION_KEYS` is set), and the **user id** who added it. No contact data | Life of the endpoint; deleted with the workspace. The secret is readable by `service_role` alone — no policy and no grant reaches it from a client key, because anything that can read it can forge our signature |
| `webhook_subscriptions` | opaque Google/Graph subscription and resource ids plus a client-state **hash**; no event body or customer content (#245) | Renewed for the live connection, revoked on disconnect/replacement, and purged with the workspace |
| `api_keys` | a **name** the owner typed, a **token hash**, the **user id** who created it and the one who revoked it. No contact data, and the token itself is never stored (#243) | Life of the key. A revocation is a STAMP, not a delete: "when was that turned off, and by whom" is the first question after an incident and a deleted row cannot answer it. Rows go with the workspace in the teardown — a workspace that has been erased must not leave a live token that still resolves to its id |
| `company_apps` | a **name** somebody who runs the workspace typed for an app of its own, and the **user id** who made it and the one who removed it. No contact data (D275) | Life of the workspace. A removal is a stamp, not a delete, for the reason a revoked key stays. Rows go with the workspace in the teardown |
| `app_connections`, `app_connection_numbers` | which app is connected, the **user id** it works for, who connected it, who last allowed it more, who paused or ended it, the names of its permissions, and which of the workspace's numbers it may use. No contact data, and no token (D275) | Life of the workspace. An ended connection is a stamp, not a delete: "what could that app do, who allowed it and when did it stop" is the question after an incident. Rows go with the workspace in the teardown |
| `app_allow_requests` | a request to connect an app, as the server checked it: which app, its client id and return address, the names of the permissions asked for, and the **user id** who was signed in. Once answered, the workspace, the connection and the **hash** of a one-use code. No contact data (D275) | Ten minutes to answer, a code that lasts sixty seconds, and the row is erased a day later. Rows go with the person's account and with the workspace |
| `app_tokens` | the **hash** of each token a connection carries, its kind, where it works, when it ends and whether it was used. The token itself is never stored, and the server cannot read this table (D275) | An access token lasts an hour and a refresh token thirty days unused. Erased a day after they end, and seconds after the connection is disconnected. A used refresh token is kept until it would have expired, so a second use is recognised |
| `app_counts` | how much of a daily or hourly limit was used: the limit's name, a number, and whose count it is, which is the workspace, an app's name or id, or a **user id**. No contact data, and the server cannot read this table (D275) | One row for one day or hour. Erased two days after that day or hour ends. Rows go with the workspace in the teardown |
| `app_limit_rows` | a number for one limit on connected apps, for everyone, a plan, one workspace or one connection, with the **user id** who set or ended it and a reason we typed. No contact data (D275) | Never rewritten: a change ends the row and adds another, so the table is its own history. A workspace's rows go with it in the teardown; rows for everyone or a plan belong to no workspace and stay |
| `app_connection_notices` | an email still to be sent about an app that was let in: the **email** of the person it goes to as it was at that moment, their **user id**, the one who pressed Allow, and which connection. The server cannot read this table (D275) | Deleted once it is sent, and after three days at the latest. Deleted at once with the account of the person it goes to |
| `data_exports` | a notify-email id and copies of the records listed in [Workspace export coverage](#workspace-export-coverage) | Expired exports deleted at 7 days (#378). Customer erasure revokes current copies of workspace, conversation and task data, and removes those files before the erasure receipt is completed. |
| `bulk_contact_notices` | which member exported or deleted many contacts since the last owner email, as counts and times; no names or numbers | Life of the membership; purged with the workspace |
| `usage_events`, `usage_alerts`, `egress_events`, `company_ai_usage`, `call_records`, `provider_costs`, `billing_disputes`, `prepayments`, `referrals` | volumes and Stripe ids; no names or bodies | Billing record |

Push and ring evidence (D142) is not kept in the database. The API sends it to
PostHog as two events under the workspace's id: `push_attempt`, one per push the
server sends (purpose, channel, platform, priority, the provider's response
class and HTTP status, latency, the call session id and when it started), and
`ring_beacon`, one per ring stage a member's device reports (platform, app
version, stage, the call session id, the device's clock when believable, OS,
permission and standby state). Production events carry no member id (D147), so
account deletion has nothing to erase there; the rig and local runs add the
`user_id`. No number, name, message, endpoint or device token, and every
property passes the API's scrubber (`apps/api/src/observability/scrub.ts`).
PostHog keeps events for its retention window, one year on the free plan
(posthog.com/docs/data/events-retention, read 2026-11-07).

The call and text lifecycle events (`call_started`, `call_ended`,
`call_outcome_revised`, `message_sent`, `message_received`, docs/MONITORING.md)
are the same class: the workspace id, the call session id, directions,
outcomes, durations, a two-letter country from the area code, provider error
codes and segment and media counts. Never the number or the body.

The hourly `ops_snapshot` event carries four totals: files, their bytes, open calls and stuck
calls. PostHog has no sign-in to the database.

## 6. No personal data

`alert_email_days`, `app_proofs_spent`, `app_release_policy`, `app_switches`, `company_modules`, `conversation_reads`,
`conversation_tags`, `delete_counts`, `sign_in_proofs`, `not_me_links`, `workspace_leaders`, `account_deletions`, `feature_flags`, `feature_flag_overrides`, `grace_notices`,
`high_priority_push_budget`, `high_priority_push_days`,
`inbound_notification_days`, `live_updates_taken`, `message_mentions`,
`outbound_call_authorizations`, `outbound_dial_leases`, `ownership_confirmations`,
`realtime_topic_seq`,
`ownership_transfers`, `retention_notices`, `stored_files_month`, `stored_files_total`, `template_uses`.

Ids and counters. Listed rather than omitted, so "not in the document" always
means "somebody forgot", never "deliberately excluded".

One of them deserves a sentence rather than a place in a list.
`ownership_confirmations` (#537) holds no name, address or message — a workspace
id, a user id, which handover step it is for, and a **hash** of the six-digit code
that was emailed. It is a CREDENTIAL rather than personal data, which is why it is
here and not in section 5: nothing in it describes a person. It is also
short-lived by construction — a row is spent on first use and dead after ten
minutes either way — so there is nothing to retain and nothing an export would
usefully contain. `sign_in_proofs` (D308) holds one for each sign-in, with when the right
code was given; a row goes a day after its code ran out, at that person's next
code. `app_proofs_spent` (D275) holds, for one person, when they last turned a connected app
back on, so the code they gave for it is used once; the row is written over the next time
and goes with the account. `delete_counts` holds how many things one person deleted in the last hour and the
last day, as numbers. `not_me_links` (D331) holds the hash of a link in an email about a big
change for 30 days, `workspace_leaders` since when somebody runs a workspace, and `account_deletions` who
asked for their account to be deleted, until it is.

`template_uses` (#475) is here for the same conditional reason, and the
condition is the shape of the table: it holds a template id, a boolean, and a
timestamp. There is no `contact_id` and no `conversation_id`, deliberately — a
usage counter is aggregate, but *which reply did you send this person* is a
per-contact fact, and nothing that needed the ledger (sorting a picker, finding
dead templates, gating a delete confirmation) needed that. Adding either column
would move this row to section 5 and is its own decision, which is exactly why
they were left out rather than added "in case".

---

## Workspace export coverage

The workspace download contains the active contact and work records described
below. Member records include display names and role history. Data covered by
a separate download remains available through that download.

The export's files list contains eligible attachments, text message files and
voicemail recordings. Each download checks the current file and charges the
workspace's egress allowance before issuing a short-lived link.

| Reason | Tables or fields |
|---|---|
| Included in the contact file or used only as its search index | `contacts.custom_fields`, `contacts.custom_values` |
| Display names are included with member records. Account-wide profile settings belong to the member. | `profiles` |
| Generated from exported messages or other records | `conversation_summaries`, `conversation_unread_basis`, `task_counters` |
| Event logs support operational review. The owner can download the audit log separately. | `conversation_events`, `task_events`, `record_activity`, `audit_log`, `call_member_legs` |
| Individual workflow preferences and delivery state | `conversation_snoozes`, `conversation_member_prefs`, `saved_views`, `task_subscribers`, `task_notify_windows`, `notification_prefs`, `notification_reads`, `notification_read_items`, `alert_escalations`, `pending_notifications` |
| Workspace configuration and routing records | `appointment_reminder_rules`, `blocked_senders`, `invites`, `on_call_shifts`, `companies`, `phone_numbers`, `number_access`, `number_health`, `company_ai_settings`, `voicemail_greetings`, `lead_sources` |
| Contact fields include the source and time of consent. Compliance evidence is retained separately. | `contact_consent_events` |
| Task relationship and external calendar synchronization state | `task_tags`, `record_references`, `task_links`, `task_calendar_links`, `calendar_outbox`, `calendar_reminder_replans`, `calendar_attention_notices`, `calendar_visit_events`, `calendar_visit_syncs` |
| Carrier provisioning records can contain identity proofs. | `number_port_outs`, `text_enablement_orders`, `messaging_registrations`, `port_requests` |
| Sessions, credentials, tokens, recovery and security controls | `user_sessions`, `push_subscriptions`, `device_push_tokens`, `calendar_feed_tokens`, `calendar_connections`, `calendar_grant_revocations`, `oauth_states`, `member_telephony_credentials`, `mfa_recovery_codes`, `mfa_recovery_attempts`, `second_factor_notices`, `former_sign_in_emails`, `public_links`, `webhook_endpoints`, `company_apps`, `app_connections`, `app_connection_numbers`, `app_limit_rows`, `app_allow_requests`, `app_tokens`, `app_counts`, `webhook_subscriptions`, `api_keys` |
| Private feedback sent to Loonext | `cancellation_reasons` |
| Prospect records, member email routing and delivery diagnostics | `contact_messages`, `widget_verifications`, `marketing_contacts`, `marketing_claim_days`, `email_events`, `email_suppressions`, `email_ledger`, `email_sends`, `waiting_emails`, `app_connection_notices` |
| Short-lived access, carrier and outgoing delivery logs | `public_link_access`, `webhook_events`, `webhook_deliveries`, `webhook_disable_emails`, `state_transition_outbox`, `front_desk_runs` |
| Audit metadata about downloads | `data_exports` |
| A second copy of the workspace's own records while it is being restored | `restore.rows` |
| What support did to give a workspace back. Its own activity log has the steps | `support.requests`, `support.links`, `support.objections`, `support.proofs`, `support.work`, `support.untold`, `support.log` |
| Who works in support, and how they sign in | `support.staff`, `support.passkeys`, `support.passkey_links`, `support.challenges`, `support.sessions` |
| Counts behind an email to the owner about large contact exports and deletions | `bulk_contact_notices` |
| Provider account, billing and metering records. Usage has a separate export. | `stripe_connect_accounts`, `usage_events`, `usage_alerts`, `egress_events`, `company_ai_usage`, `call_records`, `provider_costs`, `billing_disputes`, `prepayments`, `referrals` |

## What this tells the three issues that depend on it

**#227 — what deletion must cover.** Sections 1–3 are in scope for a workspace
closure. Two things deliberately outlive it and both are defensible: `opt_outs`,
because the record belongs to the person who sent the STOP; and
`contact_consent_events`, stripped, because CASL requires the record for three
years. §4 is not reachable by any workspace deletion at all — a prospect has no
workspace — which is why it needed its own path.

**#284 — what retention applies to.** Every row above states one. The ones with
no natural expiry are the ones to argue about: `contacts`, `messages` and
`calls` are the product and last as long as the workspace does.

**#318 — the per-data-class location map.** The section headings name each
class. The D203 migration clears stored SSN/SIN fragments from
`messaging_registrations` and `port_requests`.
**IP addresses** appear in four places (`audit_log.actor_ip`, `contact_messages.ip`,
`widget_verifications.ip`, `marketing_claim_days.network`; the last three hold the
/64 of an IPv6 address) —
`user_sessions` and `public_link_access` store derived geography rather than the
address, on purpose.

## Related

- `docs/DISASTER-RECOVERY.md` §4 — the stores that are not Postgres
- `docs/OPERATIONS.md` — `erase-contact.mjs`, the non-customer erasure path
- `docs/DECISIONS.md` D71/D75 — retention decisions made since
