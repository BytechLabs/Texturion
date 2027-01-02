"use client";

import { nameMergeFields } from "@loonext/shared";

import { SettingsLink } from "@/components/settings/settings-link-guard";
import Link from "next/link";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useT } from "@/i18n/provider";
import { useTemplates } from "@/lib/api/templates";
import { usePointerCoarse } from "@/lib/use-pointer-coarse";

/**
 * Saved-replies picker (APP-LAYOUT-V2 §3.1). Selecting inserts the template
 * BODY into the draft — the §5 footer/attestation rules still apply
 * server-side untouched.
 *
 * Two presentations (#123): on a pointer device it is an anchor-based popover
 * over the composer with an autofocused search. On TOUCH that model breaks —
 * the popover anchors near the bottom of the screen and the autofocus
 * keyboard slides up over it. So on coarse pointers it becomes a bottom Sheet
 * (top-anchored list, search at the top) with NO autofocus: the list is
 * immediately tappable, and if the user does tap Search the keyboard pushes
 * against the sheet from below instead of burying it.
 *
 * The picker renders no trigger of its own; the composer owns the `+`/toolbar
 * affordance and (on desktop) anchors this popover via `children`.
 */
export function TemplatePicker({
  open,
  onOpenChange,
  onInsert,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** #475: the body AND which saved reply it came from, so the send can
   *  say so. Nothing downstream can recover it from the text. */
  onInsert: (body: string, templateId: string) => void;
  /** Anchor element the desktop popover positions against (the composer pill). */
  children?: React.ReactNode;
}) {
  // #274: most-used first. Somebody opening this is about to send, and the
  // reply they send twenty times a day should not be wherever its name falls.
  const t = useT();
  // Mounted closed on every thread, so it reads nothing until it opens.
  const templates = useTemplates("use", { enabled: open });
  const rows = templates.data?.data ?? [];
  const coarse = usePointerCoarse();

  function renderEmptyList() {
    if (templates.isPending) return t("thread.loadingSavedReplies");
    if (templates.isError) return t("thread.savedRepliesLoadFailed");
    if (rows.length === 0) {
      return (
        // #66: templates live under Settings now — one human line plus
        // the actual door, never a dead end (APP-UI-ELEVATION §5).
        <span className="flex flex-col items-center gap-1.5">
          {t("thread.noSavedRepliesYet")}
          {/* #515: the door only for somebody who can walk through it.
              This empty state is the link plus one line, so a member who
              cannot make templates is told who can rather than left with
              a sentence that trails off. */}
          <SettingsLink
            section="templates"
            fallback={
              <span className="text-muted-foreground">
                {t("thread.ownerCanAddTemplates")}
              </span>
            }
          >
            <Link
              href="/settings/templates"
              onClick={() => onOpenChange(false)}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("thread.createOneInSettings")}
            </Link>
          </SettingsLink>
        </span>
      );
    }
    return t("thread.noSavedRepliesMatch");
  }

  const list = (autoFocus: boolean) => (
    <Command>
      <CommandInput
        placeholder={t("thread.searchSavedReplies")}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- Focus stays in the picker after the trigger opens it.
        autoFocus={autoFocus}
      />
      <CommandList>
        <CommandEmpty>
          {renderEmptyList()}
        </CommandEmpty>
        {rows.length > 0 && (
          <CommandGroup>
            {rows.map((template) => (
              <CommandItem
                key={template.id}
                value={`${template.name} ${template.body}`}
                onSelect={() => {
                  // #475: the id rides along with the words, because after the
                  // insert nothing can tell this body from a typed one.
                  onInsert(template.body, template.id);
                  onOpenChange(false);
                }}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {template.name}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {nameMergeFields(template.body, t)}
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );

  if (coarse) {
    return (
      <>
      {children}
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="max-h-[70svh] gap-0 rounded-t-2xl border-app-line bg-app-paper p-0 pb-[env(safe-area-inset-bottom)]"
          // Do not steal focus to the search on open — that is what raised the
          // keyboard over the list. The user taps a reply directly, or taps
          // Search deliberately.
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <SheetHeader className="border-b border-app-line-soft px-4 py-3">
            <SheetTitle className="text-[15px]">
              {t("thread.savedReplies")}
            </SheetTitle>
            <SheetDescription className="sr-only">
              {t("thread.pickASavedReply")}
            </SheetDescription>
          </SheetHeader>
          {list(false)}
        </SheetContent>
      </Sheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {children ? <PopoverAnchor asChild>{children}</PopoverAnchor> : null}
      <PopoverContent aria-label={t("thread.searchSavedReplies")} align="start" side="top" className="w-80 p-0">
        {list(true)}
      </PopoverContent>
    </Popover>
  );
}
