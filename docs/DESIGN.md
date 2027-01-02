# Loonext — Design System & UX Decisions

**Status: CURRENT DIRECTION (#323).** Describes how the product works today. Where it disagrees with `docs/DECISIONS.md`, that file wins.

Binding design decisions for the web app. Same authority as DECISIONS.md: implement, don't
re-litigate. The buyer is a plumber, landscaper, cleaner, or salon owner — often on a phone,
in a truck, between jobs. Every screen must feel calm, obvious, and fast. The emotional
target: "this thing respects my time."

**Brand (#206):** the identity everywhere — logo, favicons, app icons, OG, wordmark — is the
double-o mark; `brand/README.md` is the source of truth. The wordmark is "Loonext" in Golos
Text SemiBold with only the second o in the accent (olive `#66801F` light / lime `#B9CF57`
dark), rendered as text spans in code, never an image. "Petrol" below is this doc's historical
in-app accent token, not the brand mark; the old loon-on-petrol tile is retired.

---

## G1. Design principles

1. **Calm.** Warm neutrals, one confident accent, generous whitespace, border-first surfaces
   (shadows only on overlays). No gradients-as-decoration, no marketing chrome inside the app.
2. **The conversation is the hero.** Everything else (nav, panels, meta) recedes. Message
   text is the largest, darkest thing on the inbox screens.
3. **Plain language.** No jargon: "Texting activates in about a week" not "10DLC campaign
   vetting pending". Compliance complexity is absorbed by the product, explained in one
   sentence, never dumped on the user.
4. **Mobile is not a viewport, it's the primary user.** Every flow works one-handed on a
   375px screen. Desktop is the enhancement.
5. **Nothing mysterious.** Every async state (provisioning, registration, sending, delivery)
   is visible, named, and honest. No spinners without words.
6. **Fast by feel.** Optimistic UI on send (the queued row IS the optimism), realtime
   everywhere, skeletons over spinners, 150–200ms ease-out transitions, no bounce.

### G1.1 Nothing cluttered

Every screen on the website, iPhone and Android keeps these. They are about the whole
screen with a busy week's data on it, not about the part that was just added. A change
people can see is checked against them before it merges (`.claude/skills/design-review`).

1. **One main action in view.** The rest are behind a tap or in the menu. Two or three
   ways to do nearly the same thing are one button that opens them.
2. **Everything appears once.** The same photo, amount, name or number isn't in two
   sections of one screen, and a value isn't repeated under a heading that already says it.
3. **Rows are plain.** Who, what, and one figure or time. Pressing the row opens what can
   be done with it. The same button is never repeated down a list, for a list of people too.
4. **History is one line per thing, in its latest state.** The steps in between open from
   that line. Something done and taken back leaves nothing behind.
5. **Only what the person needs to do the work.** No file names, sizes, ids or technical
   words. Empty fields share a line instead of taking one each. A section with nothing in it
   isn't shown, and neither is a filter over a handful of lines.
6. **Different states look different at a glance**, by shape, icon or position, and never
   by colour or by a few grey words alone. Away and free are not the same grey line.
7. **A state somebody can set has a sign**, wherever that person, number or thing is shown,
   and the same sign everywhere. A menu that offers "Undo it" is not a sign.
8. **An action is where people look for it**, on the thing it changes. What it causes later
   is said where it is chosen.
9. **Adding means taking away.** Something new on a busy screen replaces, folds or removes
   something that was there.

## G2. Design tokens

Implemented as CSS variables in `globals.css` (shadcn/ui convention, light + dark).

- **Typography:** Inter (variable, self-hosted via `next/font`; `font-feature-settings:
  "cv11","ss01"`; tabular numbers for usage/billing figures). Scale: 13px meta, 14px body-ui,
  15px message text (16px on mobile — prevents iOS zoom), 18/24/30px headings. Line-height
  1.5 body, 1.2 headings. Weight: 400/500/600 only.
- **Color (light):** background `stone-50` (#FAFAF9); surfaces white; text `stone-900`/
  `stone-500` secondary; borders `stone-200`.
  **Accent — "petrol":** deep blue-green, `#0F766E` (teal-700) as primary, `teal-800` hover,
  `teal-50` tinted backgrounds. Trustworthy, calm, distinct from generic SaaS indigo.
  Semantic (muted, used sparingly): success `emerald-600`, warning `amber-600`, danger
  clay `#a95937`, info `sky-600`.
- **Color (dark):** background `stone-950`, surfaces `stone-900`, borders `stone-800`,
  accent `teal-500` on dark. Dark mode ships in MVP: system-follow + manual toggle in
  settings (class strategy, `next-themes`).
- **Radius:** `--radius: 0.625rem` (10px). Pills fully rounded. **Shadows:** none on cards
  (1px border instead); `shadow-lg` only on popovers/dialogs/drawers.
- **Spacing:** 4px grid; screen gutters 16px mobile / 24px desktop; section spacing 24/32px.
- **Motion:** 150ms ease-out micro (hover, focus), 200ms ease-out overlays/panels,
  new-message arrival = 200ms fade + 4px rise. `prefers-reduced-motion` disables all.
- **Icons:** lucide-react, 16px in-line / 20px nav, `stroke-width={1.75}`.

### G2.1 Token discipline (#320)

Theme bugs kept arriving one at a time, found by whoever happened to toggle: mobile
auth screens unreadable in light (#218), map pins illegible in dark (#219), hovered
rows invisible in light, a hover state that never lit up, a storage slice nobody
could see. Each was fixed properly; the pattern was the problem.

**The rule is one sentence: a colour in app code comes from a token.** Not because
literals are ugly — because a literal gets whichever mode its author had open, and a
token gets both for free. `apps/web/src/app/(app)/token-discipline.test.ts` enforces
it and names every exception with its reason.

**What may hold a literal, and why each one is not a loophole:**

| Case | Why |
|---|---|
| `error.tsx`, `global-error.tsx` | They render when the thing that styles them has failed. `global-error` replaces the root layout, so a token could resolve to nothing on the one screen whose job is to work when nothing else does. |
| `not-found.tsx` | Rendered outside the authenticated shell, where the app token scope is absent. |
| `manifest.ts`, the `theme-color` meta | The operating system and the browser chrome read these values. Neither has any concept of our tokens. |
| Brand marks, the wordmark, the version footer's olive "o" | A mark whose colour changes with the interface is not a mark. |
| Google's logo on the OAuth button | Their brand guidelines require those exact four values; theming them makes the button unrecognisable as the thing it is. |
| Open Graph images | Rendered server-side to a PNG for a social platform. There is no theme, and no stylesheet of ours reaches the viewer. |

Every one of those is a claim that *the app's tokens do not reach this surface*.
Convenience is not on the list, and "add it to the allow-list" is how a guard stops
guarding.

**Two deliberate narrowings**, so the check does not argue about things that are fine:

- **Shadows are exempt.** A drop shadow is a dark translucent smudge in both modes —
  that is what a shadow is. None of the bugs above was a shadow.
- **Three-digit hex is exempt.** `#fff` on a map marker's hairline border sits against
  a photographic tile, not a themed surface.

**Surfaces drawn over something that is not a token.** A map pin's contrast target is
the basemap, not the app background — but it still takes its fill from
`var(--app-petrol)` rather than a copy of it, because the risk there is palette drift
rather than mode blindness. The rule holds for the same reason with a different
argument: one definition, one place to change it.

**Cross-platform.** Three platforms, three token systems, and a fix in one is not a
fix in the others — which is why #218 and #219 each had to name both iOS and Android.
The marketing site had its own palette when this was written; **#362 reversed
that** — by owner decision, marketing, the web app, Android and iOS now all carry
the mobile apps' Paper & Olive. This paragraph cited #362 as authority for the
opposite conclusion, which is the hazard #323 names: a document confidently
stating the state of the world it was true in. The guard still covers the web app
only, deliberately: lumping four token systems together would leave it unable to
say anything precise about any of them, and that argument is unaffected by which
palette they hold.

**Not yet mechanical, and #320 stays open for it:** contrast ratios against WCAG
thresholds, and both-theme capture on the phone clients. Both need rendered output.
The reason that is not simply "next" is #320's own devil's advocate — pixel-diff
regression produces noisy diffs that get rubber-stamped, which converts a gate into a
rubber stamp and is worse than nothing. Whatever ships there should assert contrast
ratios, which fail only when something is genuinely wrong.

## G3. App architecture & navigation

- The signed-in sidebar groups Search, For you and Lou above the selected number.
  The number expands Inbox and Calls, with Scheduled under Inbox. Calls
  and its voicemail view follow the same number.
  Tasks, Planner and Contacts use workspace data. The icon rail has the same
  order. Trash and the sidebar toggle are in the footer.
- **Desktop (≥1024px):** three-region shell.
  Left sidebar 232px when labeled and 56px as an icon rail. The workspace
  switcher stays at the top. The active item uses the Paper & Olive tint and
  its paired text color.
  Middle: conversation list, 360px, own scroll.
  Right: thread pane (flexible) with a 320px contact panel toggled by an info button
  (persisted preference).
- Below the desktop breakpoint the bottom tab bar shows For you, Inbox,
  Tasks, Lou and More. It uses the target sizing in `docs/APP-LAYOUT-V2.md` §7
  and safe-area padding. More opens the account and workspace sheet.
- **URLs:** `/inbox` (list; `?status=&assignee=&tag=&q=` filters in the URL),
  `/inbox/[conversationId]` (thread), `/contacts`, `/contacts/[id]`, `/templates`,
  `/settings/{workspace|team|billing|usage|notifications|numbers|profile}`, `/onboarding/*`,
  auth at `/login`, `/signup`, `/reset-password`, `/invite/[token]`, `/join` → signup.
- **Command-K** (desktop): jump to conversation/contact, "new conversation", nav. Built on
  cmdk (ships with shadcn).

## G4. The inbox (list)

- Row anatomy (68px): unread dot (petrol, 8px) → contact name (or formatted number)
  600-weight when unread → last message snippet one line `stone-500` (prefix "You:" for
  what the reader texted, a colleague's first name for theirs (D359), note icon for notes) → right column: relative time (`2m`, `1h`, `Tue`) +
  assignee avatar (18px) + status pill.
- **Status pills** (11px, uppercase-free, tinted bg + text): New = petrol tint, Open = sky
  tint, Waiting = amber tint, Closed = plain `stone-100`. Spam never shows in the default
  list (filter chip reveals it).
- Filter bar above the list: segmented "Open | Mine | All | Closed" + overflow filter sheet
  (status, assignee, tag, unread) + search field (fires `/v1/search` ≥2 chars, debounced
  250ms, results grouped Conversations / Contacts with snippet highlights).
- Sort: `last_message_at` DESC, realtime re-sort animated via FLIP (subtle).
- Unread = bold name + dot; opening a thread marks it read at once. Re-opening an
  already-read thread does not post `/read` again when the row is read and nothing anyone
  else sent is newer than your last read. A newer inbound, teammate or automated message
  always posts.
- **Empty states (bespoke, not generic):**
  - Brand new (no messages ever): the company number displayed huge (32px, tabular) with a
    copy button and: "This is your business number. Text it from your phone right now — your
    message will appear here." (This is the activation moment; make it feel like magic.)
  - Filtered-empty: "Nothing waiting on you. 🎉" one-liner, quiet.
- Skeleton rows (pulse) on first load only; realtime updates never skeleton.

## G5. The thread

- Header: contact name (tap → contact panel/mobile sheet), number below in 13px `stone-500`,
  right side: status select (inline pill dropdown), assignee select (avatar menu), overflow
  menu (Close/Reopen, Mark spam, Opt out contact, View contact).
- **Messages:** max-width 65% (85% mobile). Inbound: white card, 1px `stone-200` border,
  left-aligned. Outbound: `teal-50` bg / `teal-900` text (dark: `teal-950`/`teal-100`),
  right-aligned. 15/16px text, selectable. Timestamp + state in 11px `stone-400` under the
  last message of each cluster (cluster = same sender within 3 min).
  Delivery states: "Sending…" → "Sent" → "Delivered" (✓ then ✓ subtle); **Failed = red text
  "Not delivered — Retry"** (retry button inline when eligible; opted-out failures say
  "This customer opted out" instead).
  **Notes:** amber-50 card, dashed border, lock icon + "Internal note" label — visually
  unmistakable from SMS. **MMS:** image thumbnails (max 240px, rounded, click → lightbox),
  loading via signed-URL fetch with blur-up placeholder.
- Day dividers ("Today", "Yesterday", "Jun 12"). Timeline events (status changed, assigned,
  tagged, opt-out) render as centered 12px `stone-400` system lines with the actor's name.
- Infinite scroll-back with cursor pagination; anchored scroll position on prepend; jump-to-
  bottom pill appears when scrolled up and a new message arrives ("New message ↓").
- **Composer:** auto-growing textarea (1→6 rows), toolbar: template picker (`/` also opens
  it inline), attach image (max 3, previews as removable chips), emoji via native OS.
  Send = petrol button, Cmd/Ctrl+Enter sends, Enter = newline (SMS is not chat-app instant;
  deliberate sends). Character/segment meter appears at >120 chars: "2 segments" in 12px,
  amber at ≥4 segments — plain tooltip explains segments.
  **Banner states replace the composer** (full-width tinted card, one sentence + optional
  action): opted-out (red tint, "This customer opted out of texting. Sends are blocked.");
  registration pending for US destination (amber, "US texting activates once your
  registration is approved — usually 3–7 business days."); subscription past_due (amber,
  "Update your payment method to send messages." + button); usage cap (amber, owner gets
  "Raise cap" inline button, members see "Ask your account owner").
- New outbound conversation (compose flow): recipient field (searches contacts, accepts raw
  number with live E.164 formatting), consent checkbox ("This customer asked us to text
  them") required for new contacts, quiet-hours dialog when applicable ("It's 9:14 PM for
  this customer. Send anyway?" Send / Wait). No footer preview — the enforced first-message
  footer was removed (DECISIONS D4 reversal, 2026-07); messages send exactly as typed.

## G6. Contact panel / contacts

- Panel (thread right side / mobile bottom sheet): name (inline-editable), number with
  copy, consent status line ("Texted you first · Jun 3" or "Consent recorded by Sam ·
  May 12"), opt-out badge + revoke (if manual), address, notes (auto-saving textarea),
  tags on the conversation, prior conversations list (status + date), "Opt out this
  contact" in a quiet danger zone.
- `/contacts`: searchable list (name, number, last activity, opted-out badge), with one import
  for CSV and vCard files (choose → what each column is → preview → who was left out and why,
  downloadable). Import UI must make the
  `opted_out` column's meaning explicit.

## G7. Onboarding (the make-or-break flow)

One question per screen, progress dots, big friendly type, petrol primary buttons,
back always available, state persisted server-side (resumable). Flow:

1. **Account** (`/signup`): email+password or magic link; then the company name, alone on
   its screen. Somebody with an open invite is offered "Join {company}" first (D185).
2. **"Pick your business number"**: one field takes a city or an area code, and the area
   code decides the country (D178). The first number in it is already picked. When the area
   code has none, nearby numbers show without asking. "Already have a business number?"
   leads to the transfer (PORTING.md §8.1).
3. **Plan**: two cards with the price, how many people and how many numbers. One sentence
   covers what both include and links to the fair-use policy; no message counts or per-text
   prices (#85, #121). Then the number with a Change link, the US registration fee for
   companies that owe it (a checkbox for Canadian ones), and the checkout button with one
   line under it: cancel any time, payments aren't refunded (D310). The button sits on the first phone screen. "What happens after
   you pay" says what works when, before payment.
4. **Stripe Checkout** (hosted) → return to `/onboarding/setting-up`.
5. **Business and texting details**, for companies that owe US registration (SPEC §4.1).
   Every field has a one-line plain-English "why we ask" hint. No EIN means we register them
   as a sole proprietor.
6. **Setting-up screen** (realtime-driven, no polling UI): three checklist rows animating
   pending→done via Broadcast events — "Creating your number" → reveals the number in
   36px tabular type with a copy button and confetti-free ✓; "Registering your business
   with carriers" (US: stays pending with the timeline sentence; CA-only: instant ✓);
   "Inbox ready" → CTA "Open your inbox". If sole-prop: OTP input row appears here
   ("Enter the code we texted to (…) "). Under the list, the owner can tap how they heard
   about us, once.
7. First inbox visit: the G4 activation empty state. A dismissible progress card tracks:
   number ✓ / first inbound / first reply / teammate invited — quiet checklist, not a tour.

Registration status after onboarding lives as: (a) a slim amber banner above the inbox list
("US texting activates soon — registration in review", link to `/settings/numbers`), (b) the
full state on `/settings/numbers` (submitted/pending/approved/rejected with dates, rejection
reason in plain language + "Fix and resubmit" form). Approval fires a realtime event → banner
swaps to a green "You're live — US texting is on" toast + email already sent server-side.

## G8. Settings

Left-nav settings layout (mobile: stacked list → detail pages). Sections:
- **Workspace:** company name, business identification (used for carrier registration),
  timezone display.
- **Team:** member rows (avatar, name, role select, remove), invite by email + role,
  pending invites with expiry + revoke, seat usage line ("3 of 3 seats — upgrade for more").
- **Numbers:** number card(s) with status, registration state machine rendered as a
  friendly stepper, DELETE guarded by typed confirmation.
- **Usage:** big period meter (used / included, petrol fill → amber at 80%), projected
  overage in dollars, cap control (owner: slider/preset 2×/3×/5×/no cap + confirmation),
  6-month history bars, plain explainer of segments.
- **Billing:** plan card, change-plan dialog (upgrade instant w/ proration note; downgrade
  explains what must be released first, blocked state lists exactly what to do), "Change
  card or see invoices" → Stripe portal, cancel flow (portal) with honest copy about the
  30-day number grace.
- **Notifications:** per-user email/push toggles with sentence descriptions; push permission
  requested only from here or the first-visit prompt card (never a browser-permission ambush).
- **Profile:** display name, theme (System/Light/Dark), sign out.

## G9. Notifications & PWA

- Web Push (VAPID): notification = contact name + snippet, tap → deep-link to thread.
  In-page toast (bottom-left, quiet) when a new message arrives in a conversation you're
  NOT viewing; none when viewing (the message just appears).
- Unread favicon dot + `(3) Inbox — Loonext` title count.
- PWA: manifest (name, petrol theme-color, maskable icon), service worker (push + offline
  app-shell fallback page that says "You're offline — Loonext needs a connection"), iOS
  meta tags. Installability matters for the truck.

## G10. Voice & microcopy

- Sentence case everywhere. Contractions. Second person. No exclamation marks except the
  single activation moment. Errors: what happened + what to do, one sentence each ("That
  image is over 1 MB. Try a smaller photo."). Buttons are verbs ("Send", "Invite", "Raise
  cap"). Empty states may be warm; system states must be precise. Dates: relative under
  7 days, absolute after. Numbers formatted `(416) 555-0182` for display, E.164 under the
  hood, always.

### Glossary: one word per thing (#747)

- **Tag**, never "label". A task's tags and a conversation's tags are one workspace
  vocabulary (`task_tags` draws from it), so English says Tag, Tags, Add tag, No tags yet
  on web, Android and iOS. French says *étiquette* for both. The catalogue key names keep
  `label` in them; only the words people read changed.
- "Label" stays for what it names elsewhere: a custom field's label, a vCard property's
  label, a caller-ID label on a screened call. Each is a named exception in the guard.
- **Conversation**, never "thread". The menus already say "Delete conversation" and
  "View in conversation", and it is the same record, so English says Conversation on every
  client, in the catalogues, the marketing pages, push and email copy. French already says
  *conversation*. The catalogue key names keep `thread` in them (`thread.*` is the screen's
  namespace); only the words people read changed.
- **Inbox**, never "Messages" or "Conversations", for the place conversations are listed:
  the sidebar, the phone tab, the switch beside Calls and the page heading. French says
  *Boîte de réception*. A *conversation* is what the inbox holds, and "Messages" stays for
  the messages themselves (the Messages filter on a contact, the Messages settings group).
- **Task**, never "job", for the record in Tasks: "Task created", "Delete text and task",
  "Open task". French says *tâche*, never *travail*. "Job" stays for the work itself, away
  from the app: a job-site address, "out on the job", and what a customer reads, such as
  the job photos page. Each is a named exception in the guard. A booked task the customer
  is reminded of is their **appointment**. The rated work is "the work". Catalogue key
  names and code keep `job` in them; only the words people read changed.
- **Number**, never "line", for a phone number: "How this number answers", "this number's
  hours", "our business number", "Number busy". A number is what the customer dials and
  what the plan sells, so one word covers both. "Line" keeps its other meanings: a line of
  text ("one per line", "Copy the line below", "the first line of what they said", "Tap any
  line"), a line item, "Line of work", and the `{line}` placeholders. The bare word is not
  banned; the guard matches the phrases a phone line turns up in (this/that/each/every line,
  business/phone/shop/office/field/shared line, the line you watch, a line's, Line busy).
- **Contact** and **customer** both stay, with defined meanings. A Contact is the saved
  record (the Contacts list, a contact's page). "Customer" is the person in a sentence ("the
  customer sees this"). Nothing is renamed and no guard covers the pair.
- **Audit log**, never "History" or "Activity log", for the tamper-proof record of every
  change to a workspace (#755). French says *Journal d'audit*. Its page is
  `/settings/audit-log`, and `/settings/history` redirects there. "Activity" is the timeline
  on a contact, task, conversation or call (#714), a different thing. "History" keeps its
  other meanings, such as a customer's message history.
- The guard: `apps/web/src/i18n/retired-words.test.ts`, `RetiredWordsTest.kt` (Android) and
  `RetiredWordsTests.swift` (iOS) read each client's English catalogue and fail when a
  value says "label" (a tag), "thread" (a conversation), "job" (a task), a phone line,
  "History" as a name or "Activity log" without a named exception, when a menu row calls the
  inbox something else, or when an exception stops matching. A new
  retired word goes in the same three tests.

## G11. Accessibility & quality bar

- **Canonical accessibility contract:** `docs/APP-LAYOUT-V2.md` §7 owns the WCAG 2.2
  Level AA requirements, including the keyboard path, names and roles, target sizing,
  contrast, reduced motion and gallery behaviour. Do not restate its thresholds here;
  `docs/ACCESSIBILITY.md` records what is verified and what remains unverified.
- Performance: skeletons < 100ms, route-level code splitting, list virtualization
  (conversation list + thread) via `@tanstack/react-virtual`, images lazy + blur-up.
- Every interactive state designed: hover, focus, active, disabled, loading, error, empty.

## G12. Frontend architecture

- **Data:** TanStack Query over a typed API client (`packages/shared` zod schemas infer
  request/response types; client throws typed `ApiError` mapped to toasts/banners by code).
  Query keys per company; realtime Broadcast events invalidate/patch precisely (message
  arrives → patch thread + reorder list, no refetch storms; reconnect → refetch page 1).
- **Auth:** `@supabase/ssr` cookie session; middleware-guarded app routes; company context
  in a provider (X-Company-Id header injection); invite-accept flow completes membership then
  lands in `/inbox`.
- **State:** URL is the state for filters; React state for UI; no global store beyond Query.
- **Forms:** react-hook-form + zod resolvers (same schemas as the API).
- **Toasts:** sonner (quiet, bottom), only for async outcomes not visible in-place.
- New deps allowed for the UI wave: `@tanstack/react-query`, `@tanstack/react-virtual`,
  `next-themes`, `sonner`, `react-hook-form`, `@hookform/resolvers`, `cmdk`, `date-fns`,
  `papaparse` (CSV preview), lucide-react + required shadcn/ui components. Nothing else
  without cause.
