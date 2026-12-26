"use client";

import {
  Ban,
  ChevronDown,
  Download,
  FileText,
  Smartphone,
  Upload,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { useT } from "@/i18n/provider";
import { useExportContacts } from "@/lib/api/contacts-export-hook";
import { ApiError } from "@/lib/api/error";
import { contactsPickerSupported } from "@/lib/contacts/contacts-picker";
import { updateSearch } from "@/lib/url/search-state";

import { ImportWizard } from "./import-wizard";
import { NewContactDialog } from "./new-contact-dialog";
import { PhonePickerDialog } from "./phone-picker-dialog";
import { VCardImportDialog } from "./vcard-import-dialog";

/** Which import dialog is open (only one at a time). */
export type ImportSource = "csv" | "vcard" | "phone" | null;

/**
 * Contacts toolbar actions (D20). Two regions:
 *   • Export — `contacts.bulk` → GET /v1/contacts/export, honoring the current search `q` ("export what I'm looking at").
 *   • Import — owner/admin only → one menu (CSV · vCard · Pick from phone). The
 *     phone item is a progressive enhancement: it appears only where the Web
 *     Contacts Picker is supported (Chrome for Android), never as a fake button.
 *
 * The open import dialog is controlled by the page so the empty-state "Import
 * CSV" button can open the same CSV wizard. On a phone the actions, and the link
 * to blocked numbers, sit in one menu beside New contact.
 */
export function ContactsActions({
  canImport,
  canExport,
  /** The live search query, so export mirrors what the user is looking at. */
  query,
  tagId,
  importSource,
  onImportSourceChange,
}: {
  canImport: boolean;
  /** `contacts.bulk`: an export is every customer at once. */
  canExport: boolean;
  query: string;
  /** #695: the tag the list is narrowed to, so export mirrors it too. */
  tagId?: string;
  importSource: ImportSource;
  onImportSourceChange: (source: ImportSource) => void;
}) {
  const t = useT();
  const exportContacts = useExportContacts();
  const [exportError, setExportError] = useState<string | null>(null);
  const setImportSource = onImportSourceChange;

  // Feature-detect the Web Contacts Picker on the client only — server render
  // has no `navigator`, and detecting after mount avoids a hydration mismatch
  // (the phone item is simply absent until the effect runs).
  const [pickerSupported, setPickerSupported] = useState(false);
  useEffect(() => {
    setPickerSupported(contactsPickerSupported());
  }, []);

  function runExport() {
    setExportError(null);
    exportContacts.mutate({ q: query, tagId }, {
      onError: (cause) =>
        setExportError(
          cause instanceof ApiError
            ? cause.message
            : t("contacts.exportFailed"),
        ),
    });
  }

  if (!canExport && !canImport) return null;

  const importItems = (
    <>
      <DropdownMenuItem onSelect={() => setImportSource("csv")}>
        <FileText strokeWidth={1.75} aria-hidden />
        {t("contacts.importCsv")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setImportSource("vcard")}>
        <FileText strokeWidth={1.75} aria-hidden />
        {t("contacts.importVcard")}
      </DropdownMenuItem>
      {pickerSupported && (
        <DropdownMenuItem onSelect={() => setImportSource("phone")}>
          <Smartphone strokeWidth={1.75} aria-hidden />
          {t("contacts.importFromPhone")}
        </DropdownMenuItem>
      )}
    </>
  );
  const exportLabel = exportContacts.isPending
    ? t("contacts.exporting")
    : t("contacts.exportAction");

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="hidden items-center gap-2 md:flex">
        {canImport && (
          <Button asChild size="sm" variant="ghost">
            <Link href="/settings/blocked-numbers">{t("blockedNumbers.title")}</Link>
          </Button>
        )}
        {canExport && (
          <Button
            variant="outline"
            size="sm"
            onClick={runExport}
            disabled={exportContacts.isPending}
          >
            <Download strokeWidth={1.75} aria-hidden />
            {exportLabel}
          </Button>
        )}

        {canImport && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Upload strokeWidth={1.75} aria-hidden />
                {t("contacts.importAction")}
                <ChevronDown strokeWidth={1.75} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {importItems}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <HeaderMoreMenu className="md:hidden">
        {canExport && (
          <DropdownMenuItem onSelect={runExport} disabled={exportContacts.isPending}>
            <Download strokeWidth={1.75} aria-hidden />
            {exportLabel}
          </DropdownMenuItem>
        )}
        {canImport && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("contacts.importAction")}</DropdownMenuLabel>
            {importItems}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings/blocked-numbers">
                <Ban strokeWidth={1.75} aria-hidden />
                {t("blockedNumbers.title")}
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </HeaderMoreMenu>

      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          {exportError}
        </p>
      )}

      {canImport && (
        <>
          <ImportWizard
            open={importSource === "csv"}
            onOpenChange={(open) => setImportSource(open ? "csv" : null)}
          />
          <VCardImportDialog
            open={importSource === "vcard"}
            onOpenChange={(open) => setImportSource(open ? "vcard" : null)}
          />
          {pickerSupported && (
            <PhonePickerDialog
              open={importSource === "phone"}
              onOpenChange={(open) => setImportSource(open ? "phone" : null)}
            />
          )}
        </>
      )}
    </div>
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
