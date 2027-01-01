"use client";

import { Ban, Download, ListChecks, Upload, UserPlus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { focusSelectionBar } from "@/components/ui/selection-bar";
import { useT } from "@/i18n/provider";
import type { ContactFieldFilter } from "@/lib/api/contacts";
import { useExportContacts } from "@/lib/api/contacts-export-hook";
import { ApiError } from "@/lib/api/error";
import { useCanWrite } from "@/lib/hooks/use-may";
import { updateSearch } from "@/lib/url/search-state";

import { NewContactDialog } from "./new-contact-dialog";

/**
 * Everything about the whole list except adding to it (D20), in one menu at every
 * width. Absent for somebody who can do none of it.
 */
export function ContactsActions({
  onSelect,
  canPick,
  onImport,
  canExport,
  query,
  tagId,
  field,
}: {
  /** Starts picking. Absent for somebody who can't change what they'd pick. */
  onSelect?: () => void;
  /** Whether there is anybody to pick yet. */
  canPick: boolean;
  /** Absent for anybody but an owner or an admin. */
  onImport?: () => void;
  /** `contacts.bulk`: an export is every customer at once. */
  canExport: boolean;
  /** What the list is narrowed to, so an export is what the reader is looking at. */
  query: string;
  tagId?: string;
  field?: ContactFieldFilter;
}) {
  const t = useT();
  const exportContacts = useExportContacts();
  const [exportError, setExportError] = useState<string | null>(null);

  function runExport() {
    setExportError(null);
    exportContacts.mutate(
      { q: query, tagId, field },
      {
        onError: (cause) =>
          setExportError(cause instanceof ApiError ? cause.message : t("contacts.exportFailed")),
      },
    );
  }

  if (!onImport && !canExport) {
    return onSelect ? <SelectButton onSelect={onSelect} disabled={!canPick} /> : null;
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <HeaderMoreMenu onCloseAutoFocus={focusSelectionBar}>
        {onSelect && (
          <DropdownMenuItem onSelect={onSelect} disabled={!canPick}>
            <ListChecks strokeWidth={1.75} aria-hidden />
            {t("contacts.select")}
          </DropdownMenuItem>
        )}
        {onImport && (
          <DropdownMenuItem onSelect={onImport}>
            <Upload strokeWidth={1.75} aria-hidden />
            {t("contacts.importContacts")}
          </DropdownMenuItem>
        )}
        {canExport && (
          <DropdownMenuItem onSelect={runExport} disabled={exportContacts.isPending}>
            <Download strokeWidth={1.75} aria-hidden />
            {exportContacts.isPending ? t("contacts.exporting") : t("contacts.exportAction")}
          </DropdownMenuItem>
        )}
        {onImport && (
          <DropdownMenuItem asChild>
            <Link href="/settings/blocked-numbers">
              <Ban strokeWidth={1.75} aria-hidden />
              {t("blockedNumbers.title")}
            </Link>
          </DropdownMenuItem>
        )}
      </HeaderMoreMenu>

      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          {exportError}
        </p>
      )}
    </div>
  );
}

/** Select on its own, for somebody whose menu would have nothing else. */
function SelectButton({ onSelect, disabled }: { onSelect: () => void; disabled: boolean }) {
  const t = useT();
  const label = t("contacts.select");
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={disabled}
      title={label}
      onClick={(event) => {
        // The bar has to be there before it can take the focus from this button.
        flushSync(onSelect);
        focusSelectionBar(event.nativeEvent);
      }}
    >
      {/* The French word doesn't fit beside "Nouveau client" on the smallest phones. */}
      <ListChecks className="min-[375px]:hidden" strokeWidth={1.75} aria-hidden />
      <span className="max-[374px]:sr-only">{label}</span>
    </Button>
  );
}

/**
 * #732: the page's one main action, passed to PageHeader's primary slot so it
 * is filled and last as on every page. Any member can add one, matching both
 * phone apps; import stays owner/admin.
 */
export function NewContactAction() {
  const t = useT();
  const searchParams = useSearchParams();
  // #459 ?new=<digits>: the dialer's "Add contact", which lands here rather
  // than opening a second create form inside the keypad. One create form for
  // the whole app means one set of validation rules to keep true.
  const newFromDialer = searchParams.get("new");
  const [creating, setCreating] = useState(false);
  const canWrite = useCanWrite();
  if (!canWrite) return null;
  return (
    <>
      <Button size="sm" onClick={() => setCreating(true)}>
        <UserPlus strokeWidth={1.75} aria-hidden />
        {t("contacts.newContact")}
      </Button>
      <NewContactDialog
        open={creating || newFromDialer !== null}
        onOpenChange={(next) => {
          setCreating(next);
          // #459: closing a dialer-opened dialog drops the query parameter, so
          // a later reload of /contacts does not reopen a form somebody
          // already dismissed.
          if (!next && newFromDialer !== null) {
            updateSearch((params) => params.delete("new"));
          }
        }}
        prefillPhone={newFromDialer ?? ""}
      />
    </>
  );
}
