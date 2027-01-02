"use client";

import { openNewTask } from "@/components/tasks/new-task";
import { useCanOpenSettings } from "@/components/settings/settings-link-guard";
import { openSettingsHit, useSettingsHits } from "@/components/settings/settings-search";
import {
  Ban,
  CalendarClock,
  CircleDot,
  FileText,
  Image as ImageIcon,
  Inbox,
  ListChecks,
  MessageSquareText,
  PenSquare,
  PhoneIncoming,
  Settings,
  Trash2,
  UserRoundPlus,
  Users,
  Voicemail,
  Zap,
} from "lucide-react";
import { normalizeSettingsQuery } from "@loonext/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useT } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/provider';
import type { Translate } from "@/i18n/translate";
import { useConversation, useUpdateConversation } from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { useSearch } from "@/lib/api/search";
import { useHasTeammates, useWorkers } from "@/lib/api/team";
import type { ConversationStatus } from "@/lib/api/types";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { ContactSigns } from "@/components/blocked/contact-signs";
import { useCanReachCustomers, useCanWrite } from "@/lib/hooks/use-may";
import { threadHref } from "@/lib/inbox/thread-href";

/** ts_headline snippets carry <b> markers; the palette renders plain text. */
function plainSnippet(snippet: string): string {
  return snippet.replaceAll(/<\/?b>/g, "");
}

/** image/* files get the image glyph; everything else the document glyph. */
function isImageType(contentType: string | null): boolean {
  return (contentType ?? "").toLowerCase().startsWith("image/");
}

/** A quiet metadata chip at the end of a search row (Note / Task / Done). */
function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="ml-auto shrink-0 rounded-[5px] border border-app-line bg-app-line-soft px-1.5 py-0.5 text-[10px] font-medium text-app-muted">
      {children}
    </span>
  );
}

const NAV_ACTIONS = [
  { labelKey: "shell.navForYou", href: "/for-you", icon: Zap },
  { labelKey: "shell.navInbox", href: "/inbox", icon: Inbox },
  { labelKey: "shell.navCalls", href: "/calls", icon: PhoneIncoming },
  { labelKey: "shell.navTasks", href: "/tasks", icon: ListChecks },
  { labelKey: "shell.navContacts", href: "/contacts", icon: Users },
  // #233: reachable here as well as from the inbox header, because "what is
  // queued to go out" is a question somebody has while looking at something
  // else. It takes no rail slot — a page opened a few times a month does not
  // earn permanent furniture. *Applying: Zen of Clarity.*
  { labelKey: "shell.navScheduled", href: "/inbox/scheduled", icon: CalendarClock },
  // #735: found by what people call it, not only by its name.
  {
    labelKey: "shell.navTrash",
    href: "/trash",
    icon: Trash2,
    keywordsKey: "shell.navTrashKeywords",
  },
  { labelKey: "shell.navSettings", href: "/settings", icon: Settings },
] as const;

/** What a page is found by: its name, and what people call it. */
function navWords(action: (typeof NAV_ACTIONS)[number], t: Translate): string {
  return "keywordsKey" in action ? `${t(action.labelKey)} ${t(action.keywordsKey)}` : t(action.labelKey);
}

/** Whether each word typed starts a word of `text`. */
function hasWords(text: string, query: string): boolean {
  const words = normalizeSettingsQuery(text).split(" ");
  const typed = normalizeSettingsQuery(query);
  return typed !== "" && typed.split(" ").every((token) => words.some((word) => word.startsWith(token)));
}

const STATUS_LABEL_KEYS: Record<ConversationStatus, MessageKey> = {
  new: "shell.statusNew",
  open: "shell.statusOpen",
  waiting: "shell.statusWaiting",
  closed: "shell.statusClosed",
};

/** The `/inbox/:id` conversation id currently on the stage, or null. */
function openConversationId(pathname: string): string | null {
  const match = /^\/inbox\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  const [, id] = match;
  return id === "new" ? null : id;
}

/**
 * The "Actions on this conversation" group (PORTAL-UX §1.2), rendered only when
 * a conversation is open. A context chip names the target; every row runs a
 * real mutation the thread header also exposes (done / assign / unassign /
 * status), so nothing here promises an action the palette can't perform. No row
 * prints an accelerator key: the app binds no single-letter hotkeys (the only
 * document keydown handler is the palette's own ⌘K toggle), so a printed letter
 * would advertise a shortcut that never fires. Kept in its own component so the
 * useUpdateConversation/useConversation hooks mount only with an id. Exported
 * for the palette's unit test.
 */
export function ConversationActions({
  conversationId,
  onDone,
}: {
  conversationId: string;
  onDone: () => void;
}) {
  const t = useT();
  const detail = useConversation(conversationId);
  const update = useUpdateConversation(conversationId);
  const members = useWorkers();
  const hasTeammates = useHasTeammates();
  const name = detail.data
    ? contactDisplayName(detail.data.contact)
    : t("shell.thisConversation");

  const patch = (
    body: Parameters<typeof update.mutate>[0],
    label: string,
  ) => {
    update.mutate(body, {
      onError: (e) =>
        toast.error(e instanceof ApiError ? e.message : t("shell.updateFailed")),
      onSuccess: () => toast.success(label),
    });
    onDone();
  };

  return (
    <>
      <div className="flex items-center gap-2 px-3 pb-1 pt-2">
        <CircleDot className="size-3 text-app-olive" strokeWidth={2} aria-hidden />
        <span className="truncate text-[11px] font-medium text-app-muted">
          {t("shell.conversationActionsContext", { name })}
        </span>
      </div>
      <CommandGroup heading={t("shell.actionsOnConversation")}>
        <CommandItem
          value="mark done conversation"
          onSelect={() =>
            patch({ status: "closed" }, t("shell.conversationClosed"))
          }
        >
          <ListChecks className="size-4" strokeWidth={1.75} />
          {t("shell.markDone")}
        </CommandItem>
        {/* "Make a task" (T) and "Send template" (R) used to live here, but the
            palette can't perform either from outside the thread: make-a-task is
            a per-message popover (thread/message-actions) and the template
            picker lives in the composer, and neither exposes a trigger the
            palette can fire. Their old handlers only router.push'd to the very
            conversation this group already renders over (§1.2: shown solely when
            /inbox/:id is on the stage), so the accelerator keys promised an
            action that never ran. Removed rather than ship a control that lies;
            they return once the thread grows a compose trigger the palette can
            invoke. */}
        {hasTeammates && (
          <CommandItem
            value="unassign conversation"
            onSelect={() => patch({ assigned_user_id: null }, t("shell.unassigned"))}
          >
            <Ban className="size-4" strokeWidth={1.75} />
            {t("shell.unassign")}
          </CommandItem>
        )}
        {hasTeammates && members.map((member) => (
          <CommandItem
            key={member.user_id}
            value={`assign to ${member.display_name || "teammate"} ${member.user_id}`}
            onSelect={() =>
              patch(
                { assigned_user_id: member.user_id },
                t("shell.assignedTo", {
                  name: member.display_name || t("shell.teammateInline"),
                }),
              )
            }
          >
            <UserRoundPlus className="size-4" strokeWidth={1.75} />
            {t("shell.assignTo", {
              name: member.display_name || t("shell.teammate"),
            })}
          </CommandItem>
        ))}
      </CommandGroup>
      <CommandGroup heading={t("shell.changeStatus")}>
        {(["new", "open", "waiting", "closed"] as ConversationStatus[]).map(
          (status) => (
            <CommandItem
              key={status}
              value={`change status ${status}`}
              onSelect={() =>
                patch(
                  { status },
                  t("shell.markedStatus", {
                    status: t(STATUS_LABEL_KEYS[status]),
                  }),
                )
              }
            >
              <CircleDot className="size-4" strokeWidth={1.75} />
              {t(STATUS_LABEL_KEYS[status])}
            </CommandItem>
          ),
        )}
      </CommandGroup>
      <CommandSeparator />
    </>
  );
}

/**
 * The context-aware command palette (PORTAL-UX §1.2): the real navigator. Opens
 * over any screen (⌘K, or the search glyphs dispatching `loonext:open-command`).
 * When a conversation is open it leads with "Actions on this conversation", then
 * global search (D29: conversations, contacts, tasks, attachments, templates —
 * sections, never a blended list; a section with no hits renders nothing) and
 * Go-to navigation. A calm floating layer (the one permitted subtle shadow, on
 * the dialog surface).
 */
export function CommandPalette() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");

  const conversationId = openConversationId(pathname);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Chrome sends keydown with no `key` when it autofills a field.
      if (typeof event.key === "string" && event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((current) => !current);
      }
    }
    function onOpenRequest() {
      setOpen(true);
    }
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("loonext:open-command", onOpenRequest);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("loonext:open-command", onOpenRequest);
    };
  }, []);

  // Debounce the search query (250 ms — G4) so the API sees settled input.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const search = useSearch(open ? query : "");
  // #515: which Settings destinations this role may actually be offered.
  const canOpen = useCanOpenSettings();
  const canReach = useCanReachCustomers();
  const canWrite = useCanWrite();
  const searching = query.trim().length >= 2;
  // cmdk's <CommandEmpty> is driven by its own filtered count, which is
  // meaningless while `shouldFilter` is off (the API already ranked). So in
  // search mode we render the empty/loading line ourselves: "Searching…" until
  // the first arm lands, "No matches." once every arm is in and empty.
  const results = search.data;
  const noHits =
    results?.conversations.length === 0 &&
    results.contacts.length === 0 &&
    results.tasks.length === 0 &&
    results.attachments.length === 0 &&
    results.templates.length === 0 &&
    results.voicemails.length === 0;
  // #719: the same index the settings page searches, so "time zone" works from
  // anywhere. Already limited to what this role may open. A misspelling is only
  // guessed at when nothing has the word as it was typed.
  const settingHits = useSettingsHits(searching ? query : "", noHits);
  // The actions and pages are results like the others: only those that match.
  const offers = (words: string) => !searching || hasWords(words, query);
  const newConversation = canReach && offers(t("shell.newConversation"));
  const newTask = canWrite && offers(t("tasks.newTask"));
  const pages = NAV_ACTIONS.filter((action) => offers(navWords(action, t)));
  // Settings wait for the search, so the first row stays the one Enter opens.
  const settled = !searching || results !== undefined || search.isError;
  let searchStatus: "searching" | "empty" | "error" | null;
  if (searching) {
    if (search.isError) {
      searchStatus = "error";
    } else if (search.isFetching && !results) {
      searchStatus = "searching";
    } else if (
      noHits &&
      !search.isFetching &&
      settingHits.length === 0 &&
      pages.length === 0 &&
      !newConversation &&
      !newTask
    ) {
      searchStatus = "empty";
    } else {
      searchStatus = null;
    }
  } else {
    searchStatus = null;
  }

  const reset = () => {
    setInput("");
    setQuery("");
  };
  const close = () => {
    setOpen(false);
    reset();
  };
  function go(href: string) {
    close();
    router.push(href);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
      title={t("shell.paletteTitle")}
      description={t("shell.paletteDescription")}
      // The API search already ranked results; don't re-filter them away.
      commandProps={{ shouldFilter: !searching }}
    >
      <CommandInput
        placeholder={t("shell.paletteSearchPlaceholder")}
        value={input}
        onValueChange={setInput}
      />
      <CommandList>
        {/* Local-filter mode (nav + actions): cmdk's own filtered count drives
            this. In search mode shouldFilter is off, so it never fires — the
            explicit row below owns that state instead. */}
        {!searching && <CommandEmpty>{t("shell.noMatches")}</CommandEmpty>}
        {searchStatus && (
          <div
            role="status"
            aria-live="polite"
            className="py-6 text-center text-sm text-app-muted"
          >
            {searchStatus === "searching"
              ? t("shell.searching")
              : (searchStatus === "error"
                ? t("shell.searchFailed")
                : t("shell.noMatches"))}
          </div>
        )}

        {/* Context actions on the open conversation lead the palette (§1.2). */}
        {conversationId && canWrite && !searching && (
          <ConversationActions conversationId={conversationId} onDone={close} />
        )}

        {/* What was typed names these outright, so they come before what mentions it. */}
        {(newConversation || newTask) && (
          <CommandGroup heading={t("shell.groupActions")}>
            {newConversation && (
              <CommandItem value="new conversation" onSelect={() => go("/inbox/new")}>
                <PenSquare className="size-4" strokeWidth={1.75} />
                {t("shell.newConversation")}
              </CommandItem>
            )}
            {newTask && (
              <CommandItem
                value="new task"
                onSelect={() => {
                  close();
                  openNewTask(conversationId ? { conversationId } : {});
                }}
              >
                <ListChecks className="size-4" strokeWidth={1.75} />
                {t("tasks.newTask")}
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {!searching && <CommandSeparator />}
        {pages.length > 0 && (
          <CommandGroup heading={t("shell.groupGoTo")}>
            {pages.map((action) => (
              <CommandItem
                key={action.href}
                value={`go to ${navWords(action, t)}`}
                onSelect={() => go(action.href)}
              >
                <action.icon className="size-4" strokeWidth={1.75} />
                {t(action.labelKey)}
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {searching && search.data && search.data.conversations.length > 0 && (
          <CommandGroup heading={t("shell.groupConversations")}>
            {search.data.conversations.map((hit) => (
              <CommandItem
                key={hit.id}
                value={`conversation-${hit.id}`}
                onSelect={() =>
                  go(threadHref(hit.id, { messageId: hit.matched_message_id, findQuery: query }))
                }
              >
                <Inbox className="size-4" strokeWidth={1.75} />
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="max-w-[60%] shrink-0 truncate font-medium">
                    {contactDisplayName(hit.contact)}
                  </span>
                  <ContactSigns contact={{ ...hit.contact, opted_out: hit.opted_out }} />
                  <span className="truncate text-muted-foreground">
                    {plainSnippet(hit.snippet)}
                  </span>
                </span>
                {/* The matched message is an internal note, not the customer. */}
                {hit.direction === "note" && <Chip>{t("shell.chipNote")}</Chip>}
              </CommandItem>
            ))}
            <CommandItem
              value="see-all-in-inbox"
              onSelect={() => go(`/inbox?${new URLSearchParams({ q: query.trim() })}`)}
            >
              {t("shell.searchSeeAll")}
            </CommandItem>
          </CommandGroup>
        )}

        {searching && search.data && search.data.contacts.length > 0 && (
          <CommandGroup heading={t("shell.navContacts")}>
            {search.data.contacts.map((contact) => (
              <CommandItem
                key={contact.id}
                value={`contact-${contact.id}`}
                className="group/phone"
                onSelect={() => go(`/contacts/${contact.id}`)}
              >
                <Users className="size-4" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{contactDisplayName(contact)}</span>
                    <ContactSigns contact={contact} />
                  </span>
                  {contact.name && (
                    <span className="block shrink-0 text-muted-foreground tabular-nums">
                      {formatPhone(contact.phone_e164)}
                    </span>
                  )}
                </span>
                <CopyablePhoneNumber number={contact.phone_e164} iconOnly inRow className="p-1.5" />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {searching && search.data && search.data.tasks.length > 0 && (
          <CommandGroup heading={t("shell.navTasks")}>
            {search.data.tasks.map((task) => (
              <CommandItem
                key={task.id}
                value={`task-${task.id}`}
                // `?task=` opens the URL-driven drawer (TASKS-V2 D-A); the
                // drawer itself carries the conversation context and link.
                onSelect={() => go(`/tasks?task=${task.id}`)}
              >
                <ListChecks className="size-4" strokeWidth={1.75} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{task.title}</span>
                  {/* Under the title, so that the words it was found by are never cut off. */}
                  {task.matched_line && <span className="line-clamp-2 text-muted-foreground">{task.matched_line}</span>}
                </span>
                {task.done && <Chip>{t("shell.chipDone")}</Chip>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {searching && search.data && search.data.attachments.length > 0 && (
          <CommandGroup heading={t("shell.groupAttachments")}>
            {search.data.attachments.map((hit) => (
              <CommandItem
                key={hit.id}
                value={`attachment-${hit.id}`}
                // A file lives on the thing that was said (D28) — the deep
                // link lands on its thread.
                onSelect={() =>
                  go(hit.conversation_id ? `/inbox/${hit.conversation_id}` : "/inbox")
                }
              >
                {isImageType(hit.content_type) ? (
                  <ImageIcon className="size-4" strokeWidth={1.75} />
                ) : (
                  <FileText className="size-4" strokeWidth={1.75} />
                )}
                <span className="min-w-0 flex-1 truncate font-medium">
                  {hit.file_name}
                </span>
                <Chip>
                  {hit.owner_type === "note"
                    ? t("shell.chipNote")
                    : t("shell.chipTask")}
                </Chip>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* #409: the words somebody SPOKE, findable by the same box that
            finds them when they type instead. Placed above Templates because a
            customer's voice outranks our own saved copy when both match.
            *Applying: Chunking — arms are grouped and ordered by how likely
            the reader is to have meant them.* */}
        {searching && search.data && search.data.voicemails.length > 0 && (
          <CommandGroup heading={t("shell.groupVoicemails")}>
            {search.data.voicemails.map((hit) => (
              <CommandItem
                key={hit.id}
                value={`voicemail-${hit.id}`}
                className="group/phone"
                onSelect={() => go(`/calls/${hit.call_session_id}`)}
              >
                <Voicemail className="size-4" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">
                    {hit.caller_e164
                      ? formatPhone(hit.caller_e164)
                      : t("shell.voicemail")}
                  </span>
                  <span className="ml-2 text-muted-foreground">{plainSnippet(hit.snippet)}</span>
                </span>
                {hit.caller_e164 && <CopyablePhoneNumber number={hit.caller_e164} iconOnly inRow className="p-1.5" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* #515: the result opens Settings › Templates, so it is offered only
            to somebody who can go there. A search hit that does nothing is
            worse than no hit — it reads as the app being broken. */}
        {searching &&
          search.data &&
          search.data.templates.length > 0 &&
          canOpen("templates") && (
          <CommandGroup heading={t("shell.groupTemplates")}>
            {search.data.templates.map((template) => (
              <CommandItem
                key={template.id}
                value={`template-${template.id}`}
                onSelect={() => go("/settings/templates")}
              >
                <MessageSquareText className="size-4" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{template.name}</span>
                  <span className="ml-2 text-muted-foreground">
                    {plainSnippet(template.snippet)}
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* #719: settings, by what they do rather than where they live. */}
        {searching && settled && settingHits.length > 0 && (
          <CommandGroup heading={t("shell.navSettings")}>
            {settingHits.slice(0, 8).map((hit) => (
              <CommandItem
                key={hit.id}
                value={`setting-${hit.id}`}
                onSelect={() => {
                  close();
                  openSettingsHit(router, hit);
                }}
              >
                <Settings className="size-4" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{hit.label}</span>
                  <span className="ml-2 text-muted-foreground">{hit.place}</span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

      </CommandList>
    </CommandDialog>
  );
}
