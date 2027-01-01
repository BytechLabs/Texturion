"use client";

import {
  Ban,
  Eraser,
  ExternalLink,
  FileText,
  MessageCircleOff,
  MessageSquareText,
  Phone,
  Trash2,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { roleHasCapability } from "@loonext/shared";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  BlockNumberDialog,
  useBlockedNumber,
} from "@/components/blocked/block-number";
import { usePlaceCall } from "@/components/calls/call-button";
import { CustomerErasureDialog } from "@/components/contacts/customer-erasure";
import { ExportHistoryDialog } from "@/components/contacts/export-history";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import {
  useDeleteContact,
  useOptOutContact,
  useRevokeOptOut,
} from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import { isCarrierEnforcedOptOut } from '@/lib/api/types';
import type { OptOutSource } from '@/lib/api/types';
import { sendEach } from "@/lib/api/send-each";
import { useActiveCompany } from "@/lib/company/provider";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { useCanDeleteRecords, useDeletedToast } from "@/lib/hooks/use-records-delete";
import type { RecordAction } from "@/lib/record-actions/types";
import { useNavigate } from "@/lib/use-navigate";

/**
 * #712 — the contact's ONE action list. The contact page's ⋯ and the contacts
 * list row's right-click / long-press menu both render it.
 *
 * Somebody who opted out can be neither texted nor called: the server refuses both.
 * Opt-out follows the carrier-truth rule: a STOP the customer sent is a carrier
 * block that only they can lift, so it is a note, never a button.
 */
export interface ContactActionsInput {
  t: Translate;
  optedOut: boolean;
  carrierEnforced: boolean;
  blocked: boolean;
  unblocking: boolean;
  viewer: {
    /** May change things. Somebody who only reads can neither text, call nor block. */
    canWrite: boolean;
    /** `records.delete`. */
    canDelete: boolean;
    /** False when the server says this member may not allow texts again. */
    canOptIn?: boolean;
    /** `contacts.bulk`: take a copy of the messages. */
    canExport: boolean;
  };
  /**
   * Absent on the contact's own page, whose header already has Text and Call,
   * and which is the only place to export or erase one customer.
   */
  openHref?: string;
  calling: boolean;
  run: {
    open: () => void;
    text: () => void;
    call: () => void;
    askBlock: () => void;
    unblock: () => void;
    askOptOut: () => void;
    optIn: () => void;
    askDelete: () => void;
    askExport: () => void;
    askErase: () => void;
  };
}

export function buildContactActions(input: ContactActionsInput): RecordAction[] {
  const { t, run } = input;
  const isOwnPage = input.openHref === undefined;
  return [
    {
      id: "open",
      label: t("recordMenu.open"),
      icon: ExternalLink,
      group: "primary",
      allowed: !isOwnPage,
      onSelect: run.open,
    },
    {
      id: "text",
      label: t("recordMenu.text"),
      icon: MessageSquareText,
      group: "primary",
      allowed: !isOwnPage && input.viewer.canWrite && !input.optedOut,
      onSelect: run.text,
    },
    {
      id: "call",
      label: t("recordMenu.call"),
      icon: Phone,
      group: "primary",
      allowed: !isOwnPage && input.viewer.canWrite && !input.optedOut,
      disabled: input.calling,
      onSelect: run.call,
    },
    {
      id: "export",
      label: t("contacts.exportHistoryAction"),
      icon: FileText,
      group: "primary",
      allowed: isOwnPage && input.viewer.canExport,
      onSelect: run.askExport,
    },
    input.blocked
      ? {
          id: "unblock",
          label: t("blockedNumbers.unblockAction"),
          icon: Undo2,
          group: "danger",
          allowed: input.viewer.canWrite,
          disabled: input.unblocking,
          onSelect: run.unblock,
        }
      : {
          id: "block",
          label: t("blockedNumbers.blockAction"),
          icon: Ban,
          group: "danger",
          allowed: input.viewer.canWrite,
          onSelect: run.askBlock,
        },
    {
      id: "opt-in",
      label: t("appShell.contactMarkOptedIn"),
      icon: Undo2,
      group: "danger",
      allowed: input.viewer.canWrite && input.optedOut && !input.carrierEnforced && input.viewer.canOptIn !== false,
      onSelect: run.optIn,
    },
    {
      id: "carrier-stop",
      label: t("appShell.contactCarrierOptOut"),
      group: "danger",
      allowed: input.optedOut && input.carrierEnforced,
      note: true,
    },
    {
      id: "opt-out",
      label: t("appShell.contactOptOutAction"),
      icon: MessageCircleOff,
      group: "danger",
      allowed: input.viewer.canWrite && !input.optedOut,
      destructive: true,
      onSelect: run.askOptOut,
    },
    {
      id: "delete",
      label: t("appShell.contactDeleteAction"),
      icon: Trash2,
      group: "danger",
      allowed: input.viewer.canDelete,
      destructive: true,
      onSelect: run.askDelete,
    },
    {
      id: "erase",
      label: t("appShell.customerErasureAction"),
      icon: Eraser,
      group: "danger",
      allowed: isOwnPage && input.viewer.canDelete,
      destructive: true,
      onSelect: run.askErase,
    },
  ];
}

/** What the hook needs of a contact: the list row and the detail both fit. */
export interface ContactLike {
  id: string;
  name: string | null;
  phone_e164: string;
  opted_out: boolean;
  opt_out_source?: OptOutSource | null;
  can_opt_in?: boolean;
}

/**
 * Wires a contact's action list to the API. Render `dialogs` outside any menu:
 * a dialog mounted inside menu content unmounts the moment the menu closes.
 */
export function useContactActions({
  contact,
  openHref,
  onDeleted,
}: {
  contact: ContactLike;
  openHref?: string;
  onDeleted?: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { role } = useActiveCompany();
  const canDelete = useCanDeleteRecords();
  const optOut = useOptOutContact();
  const revoke = useRevokeOptOut();
  const deleteContact = useDeleteContact();
  const announceDeleted = useDeletedToast();
  const blockedNumber = useBlockedNumber(contact.phone_e164);
  const { place, busy } = usePlaceCall();
  const [confirmOptOut, setConfirmOptOut] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const name = contactDisplayName(contact);
  const failure = (error: unknown, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback);

  const actions = buildContactActions({
    t,
    optedOut: contact.opted_out,
    carrierEnforced: isCarrierEnforcedOptOut(contact.opt_out_source ?? null),
    blocked: blockedNumber.blocked !== undefined,
    unblocking: blockedNumber.unblocking,
    viewer: {
      canWrite: blockedNumber.canManage,
      canDelete,
      canOptIn: contact.can_opt_in,
      canExport: roleHasCapability(role, "contacts.bulk"),
    },
    openHref,
    calling: busy,
    run: {
      open: () => openHref && navigate(openHref),
      // The compose route reuses the contact's thread on send, so this is safe
      // whether or not one exists yet.
      text: () => navigate(`/inbox/new?contact=${contact.id}`),
      call: () => place({ contactId: contact.id, contactName: name }),
      askBlock: () => setConfirmBlock(true),
      unblock: blockedNumber.unblock,
      askOptOut: () => setConfirmOptOut(true),
      optIn: () =>
        sendEach(revoke, contact.id, {
          onSuccess: () => toast.success(t("appShell.contactOptedBackIn")),
          onError: (e) => failure(e, t("appShell.contactOptInFailed")),
        }),
      askDelete: () => setConfirmDelete(true),
      askExport: () => setExporting(true),
      askErase: () => setConfirmErase(true),
    },
  });

  const dialogs = (
    <>
      {confirmBlock && (
        <BlockNumberDialog
          phone={contact.phone_e164}
          open
          onOpenChange={setConfirmBlock}
        />
      )}
      {confirmOptOut && (
        <ConfirmDialog
          open
          onOpenChange={setConfirmOptOut}
          title={t("appShell.contactOptOutTitle")}
          description={t("appShell.contactOptOutBody", {
            phone: formatPhone(contact.phone_e164),
          })}
          confirmLabel={t("appShell.contactOptOutConfirm")}
          pendingLabel={t("appShell.contactWorking")}
          pending={optOut.isPending}
          onConfirm={() =>
            sendEach(optOut, contact.id, {
              onSuccess: () => {
                setConfirmOptOut(false);
                toast.success(t("appShell.contactOptedOut"));
              },
              onError: (e) => failure(e, t("appShell.contactOptOutFailed")),
            })
          }
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          open
          onOpenChange={setConfirmDelete}
          title={t("appShell.contactDeleteTitle")}
          description={t("appShell.contactDeleteBody")}
          cancelLabel={t("appShell.contactKeepContact")}
          confirmLabel={t("common.delete")}
          pendingLabel={t("appShell.contactDeleting")}
          pending={deleteContact.isPending}
          onConfirm={() =>
            sendEach(deleteContact, contact.id, {
              onSuccess: (target) => {
                setConfirmDelete(false);
                announceDeleted(t("trash.contactDeleted"), [target ?? { kind: "contact", id: contact.id }]);
                onDeleted?.();
              },
              onError: (e) => failure(e, t("appShell.contactDeleteFailed")),
            })
          }
        />
      )}
      {exporting && (
        <ExportHistoryDialog contactId={contact.id} open onOpenChange={setExporting} />
      )}
      {confirmErase && (
        <CustomerErasureDialog contactId={contact.id} open onOpenChange={setConfirmErase} />
      )}
    </>
  );

  return { actions, dialogs };
}
