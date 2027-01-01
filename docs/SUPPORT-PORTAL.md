# The support portal

**Status: CURRENT DIRECTION (D337).** `docs/DECISIONS.md` wins where they differ.

`https://ops.loonext.com` is where support gives a workspace back to somebody who lost it: an
account that was taken over, or a workspace that was closed by somebody else. It is a Worker of
its own (`loonext-ops`, `apps/api/src/ops`), and it does nothing else.

## Using it

1. **Find the workspace** by its name, an address or a number, and say why you open it. Its
   activity log says that support looked, when it is locked or after three days.
2. **Press Lock it or restore it.** That starts a request. Whose account was it, which address did they write from, and when did
   they last have it? Every address it had then gets an email at once, and everybody else when you lock
   it. Each can say no, and then nothing goes on until you settled that. When it was somebody who ran
   it before, call them. Setting that aside takes somebody else in support, or a third proof with one
   among them that the person gave themselves, at their old address or with their old app.
   When no email reaches somebody who ran it before, the page asks you to call them and write down
   what they said. Nothing is handed over before that.
   Call a number the workspace had before, never one from the email that asks for the account. When
   somebody who ran it says no on the phone, later or without being asked, write that down under
   "Write down a no by phone". When they called you, call back on a number from before first. They get
   an email about it, in case it wasn't them. Whom you couldn't reach has a day to call back.
3. **Collect two proofs** out of five:

   | Proof | Who gives it |
   | --- | --- |
   | Pressed the link at their old address | they do, from our email |
   | Gave the code of the authenticator app they had then | they do, on the page of that link |
   | Somebody who ran it with them said it's them | an owner, admin or backup owner from before, signed in |
   | Knew the card that pays | you: it paid before the trouble, and they read back a small charge, which you refund |
   | Read a code back from the business number | you: call the number and say a code |

   Never a code by text, and never the address they wrote from alone.
4. **Lock the workspace** as soon as there is one proof. Everybody is signed out, and keys,
   connected apps and calendars stop. Customers' texts and calls keep arriving.
5. **Open the copy** from the minute before the trouble. That takes about half an hour at Amazon.
   The page then shows how many records come back and who would be on the team.
6. **Restore the records**, when they agree. It can be taken back for seven days.
7. **Hand it over.** They get an email with a link for a new password. This waits a day after the
   lock and its emails. Nobody waits who proved it with the link at their old address and their old
   second step, or a colleague with theirs. It is three days when they want a new address, when you
   wrote down every proof yourself, or when an email to somebody from before can't arrive. At a new
   address they press a link first.
8. **Tell them what the page says at the end**, and go through the list at the end of `docs/RESTORE.md` with them.

When it turns out that nothing was wrong, or that it isn't their workspace, close the request. That
unlocks the workspace for whoever has it. When the records are back already, take them out first.
After a wrong hand-over, closing gives the sign-in back to the address from before it, with a link
for a new password, and ends what was added since.

The start shows every open request under **Your turn** or **Waiting**, with what comes next.

## What keeps it safe

- **Cloudflare Access lets somebody in, and then their own passkey does.** The Worker checks the
  signature of Access on each request. A sign-in ends after half an hour without use, and after
  eight hours always. Locking, settling an objection, bringing records back and handing over ask
  for the passkey again when that was more than 15 minutes ago. One person locks at most five
  workspaces in a day.
- **The database decides.** The portal signs in as `support_portal`, which reads and writes no
  table. It runs the functions of the schema `support`, and each of them asks for the sign-in, the
  proofs and a reason itself. The restore asks again before it reads and before it writes.
- **Nobody can change the log for two years**. The workspace's own activity log says
  when support looked, locked it, brought records back and gave it back.
- **It never shows what a text, a note, a photo or a voicemail says**, and it can't act as a
  customer.
- **Its key at Amazon starts one state machine.** It is bound to no bucket, queue or other Worker,
  and none may be added.
- **Every hand-over sends us an email**, and so does every objection and setting one aside.

## Setting it up

Once, in this order. Nobody can use the portal before the last step.

1. **The queue for files**, before the release that brings D337:
   `npx wrangler queues create loonext-files-back --message-retention-period-secs 1209600`.
2. **Cloudflare Access** (free plan): an application for `ops.loonext.com` with one rule that
   allows the addresses of who works in support, a one-time PIN or Google to sign in, and eight
   hours. Note the team's name and the application's audience tag.
3. **The database's password.** `node scripts/ops/support-password.mjs --host <address> --out <file>`
   writes the sign-in and the portal's key to a file and prints the command that saves what the
   database checks them with.
4. **Hyperdrive**, without a cache, or the portal would show an old page. The certificates are the
   ones of the other configurations:

   ```bash
   npx wrangler hyperdrive create loonext-support --connection-string "$(head -1 <file>)" \
     --caching-disabled --sslmode verify-full --ca-certificate-id <id> --origin-connection-limit 5
   ```

   Put its id in `apps/api/wrangler.ops.jsonc`, and give the Worker its key:
   `tail -1 <file> | npx wrangler secret put PORTAL_KEY --config wrangler.ops.jsonc` in `apps/api`.
   Then delete the file.
5. **The key at Amazon**, after `scripts/amazon/restore.sh`: `aws iam create-access-key --user-name loonext-ops`.
6. **The secrets**, each with `npx wrangler secret put <name> --config wrangler.ops.jsonc` in `apps/api`:
   `ACCESS_TEAM`, `ACCESS_AUDIENCE`, `RESTORE_KEY_ID`, `RESTORE_KEY_SECRET` and `RESTORE_MACHINE`,
   which is the address (ARN) of the state machine `loonext-restore`.
7. **The release deploys it from then on.** Add the step to `ship.yml`, and the Worker to
   `scripts/ops/verify-workers-dev-off.mjs` and `scripts/ops/verify-hyperdrive.mjs`.
8. **Somebody who works in support**: allow their address in Access (step 2), then `node scripts/ops/support-staff.mjs --email <address>`, which
   prints a command and a link. Send the link to nobody but them.

## Looking after it

- **Every 90 days**, make a new key at Amazon, put it in the secrets and delete the old one.
- **Every three months**, practise on a made-up company (`docs/RESTORE.md`).
- **Somebody leaves**: take them out of Access, then
  `bash scripts/amazon/build.sh <commit> support-staff --email <address> --leaves --apply`.
- **The password and the key** can be made again at any time, with steps 3 and 4.
- **Two people in support** are better than one, because one can settle what the other may not. Step 8
  adds somebody in two minutes.
- **A lost passkey**: run the same for them, then make a new link.
