"use client";

import { roleHasCapability } from "@loonext/shared";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ContactsActions, NewContactAction } from "@/components/contacts/contacts-actions";
import { ContactsTable } from "@/components/contacts/contacts-table";
import type { ContactSelection } from "@/components/contacts/contacts-table";
import { DuplicateContacts } from "@/components/contacts/duplicate-contacts";
import { ImportContactsDialog } from "@/components/contacts/import-contacts-dialog";
import { Button } from "@/components/ui/button";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useActiveCompany } from "@/lib/company/provider";
import { contactsViewFromSearch } from "@/lib/url/contact-list-url";

/** /contacts (G6): the list, and the menu that acts on all of it. */
export default function ContactsPage() {
  const t = useT();
  const { role } = useActiveCompany();
  const canImport = role === "owner" || role === "admin";
  const canExport = roleHasCapability(role, "contacts.bulk");
  const mayPick = canImport || canExport || roleHasCapability(role, "conversations.note");
  const [importing, setImporting] = useState(false);
  const [selection, setSelection] = useState<ContactSelection>(null);
  const [canPick, setCanPick] = useState(false);
  const [picking, setPicking] = useState(false);
  const { query, tagId, field } = contactsViewFromSearch(useSearchParams());

  const importButton = canImport && (
    <Button variant="outline" onClick={() => setImporting(true)}>
      {t("contacts.importContacts")}
    </Button>
  );

  return (
    <PageFrame className="space-y-6">
      <PageHeader
        title={t("appShell.contactsTitle")}
        picking={picking}
        secondary={
          <ContactsActions
            onSelect={mayPick ? () => setSelection(new Set()) : undefined}
            canPick={canPick}
            onImport={canImport ? () => setImporting(true) : undefined}
            canExport={canExport}
            query={query}
            tagId={tagId}
            field={field}
          />
        }
        primary={<NewContactAction />}
      />
      <ContactsTable
        selection={selection}
        onSelectionChange={setSelection}
        onCanPickChange={setCanPick}
        onPickingChange={setPicking}
        duplicates={<DuplicateContacts canMerge={canImport} />}
        emptyAction={importButton}
      />
      {canImport && <ImportContactsDialog open={importing} onOpenChange={setImporting} />}
    </PageFrame>
  );
}
