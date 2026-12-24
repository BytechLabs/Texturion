# Loonext — "For You" Home + Task Views (BINDING)

**Status: IMPLEMENTED (#323).** The build spec for work that has shipped. Accurate about what was built and why; the CODE is the authority on what it does now, and `docs/DECISIONS.md` on what it should do next.

Complements docs/TASKS.md and docs/APP-LAYOUT-V2.md (written by the app-v2 spec pass). These
are product-owner decisions added 2026-07-02 answering: where do crew members see what to focus
on, and what views does the tasks page have. Keep the calm Wealthsimple aesthetic (petrol/stone,
restraint, one-obvious-thing) and the lowest-upkeep infra rule. Decision numbers (D23–D25) are
provisional — reconcile with DECISIONS.md D17–D22 when merging.

---

## D23. "For You" home — the crew member's focus queue (default member landing)

A member signing in lands on **/for-you** (owners/admins can set inbox as their default; members
default here). It is a WORKING QUEUE, not a notification log. It answers "what do I do next?"

Sections (each a calm card list, urgency-sorted, empty-state-kind):
1. **Waiting on you** — conversations assigned to me that need an answer: something in it is
   unread, the customer texted or called last, or a teammate's task on it is late. Late task
   first, then unread. Answering takes a customer off; their next text or missed call puts them
   back. A status of "Waiting on them" also takes them off until they are heard from.
2. **Your tasks** — tasks assigned to me that are open; **overdue tasks pinned to the top** with a
   quiet amber marker. Inline complete (checkbox) with optimistic + undo.
3. **Unassigned** (every member, since #416/D53) — unassigned conversations that need an answer,
   by the same rule, + unassigned open tasks, so whoever is free can pick work up. It was "Needs
   an owner", owner/admin only, until #416: the company already texts every active member the
   moment a lead lands unclaimed, so a role-gated queue sent that notification to people who could
   not open the screen it pointed at. A 1–10 crew (D12) has no dispatcher, and #388's five-minute
   response window does not survive waiting for an owner to wake up. `#106` number access still
   applies — work on a number a member is denied is not in their queue.

Each customer appears once, with what they said. An unread conversation carries a dot; it is not
listed again under a heading of its own.

Rules: everything links straight to the thread/task; one-glance; no configuration required;
realtime-updates as items are handled; fully calm (the conversation/task text is the only bold
thing). Mobile: the same sections stacked, the primary daily screen.

Nav: **For You** becomes the first primary nav item (above Inbox) for members; Inbox stays for
the full shared queue.

## D24. Notifications panel (secondary)

A bell in the top bar → a popover list of recent notifications (new inbound in a thread you're in
or assigned to, assigned-to-you, task-assigned, @mention if/when mentions ship), each with a
read/unread dot, relative time, deep-link, and "Mark all read." Backed by the existing
notification-generation pipeline (email/push already exist); add a lightweight `notifications`
read-model (or derive from conversation_events + assignments + a per-user last-seen) — pick the
lowest-upkeep shape at build (prefer deriving over a new heavy table; a small `notifications`
table with `user_id, type, entity refs, created_at, read_at` is acceptable and simplest to render).
This is secondary to /for-you; do not over-invest.

## D25. Tasks page

Replaced by D181 in `docs/DECISIONS.md`: one list grouped by day, on every device.

## Build fit

- The **/for-you** and
  notifications read models are mostly queries over existing tables (assignments, tasks,
  conversation unread, conversation_events) — prefer derived queries over new heavy tables.
- Frontend adds: `/for-you` page and the bell/notifications popover.
- All calm/Wealthsimple, mobile-first, reduced-motion, AA, realtime.
