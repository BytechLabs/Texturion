"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useAddContactAddress,
  useRemoveContactAddress,
  useUpdateContactAddress,
} from "@/lib/api/contacts";
import type { ContactDetail } from "@/lib/api/types";

import { FormEntry } from "./form-entry";

/** The addresses that aren't the one the customer is already listed with. */
export function otherAddresses(contact: ContactDetail) {
  const main = contact.address?.trim().toLowerCase();
  return (contact.addresses ?? []).filter(
    ({ address }) => address.trim() !== "" && address.trim().toLowerCase() !== main,
  );
}

/**
 * #291: the other places this customer is, and which one the van goes to. A label is
 * free text: a property manager labels by unit, a builder by lot.
 */
export function AddressList({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const addresses = otherAddresses(contact);
  const add = useAddContactAddress(contact.id);
  const update = useUpdateContactAddress(contact.id);
  const remove = useRemoveContactAddress(contact.id);

  const [adding, setAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftAddress, setDraftAddress] = useState("");

  const onError = (error: Error) =>
    toast.error(error instanceof ApiError ? error.message : t("common.saveFailed"));

  async function submit() {
    const address = draftAddress.trim();
    if (!address) return;
    try {
      await add.mutateAsync({
        address,
        label: draftLabel.trim() || null,
      });
      setDraftLabel("");
      setDraftAddress("");
      setAdding(false);
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("contacts.addressAddFailed"),
      );
    }
  }

  return (
    <div className="space-y-3">
      {addresses.map((entry) => (
        <FormEntry
          key={entry.id}
          label={entry.label?.trim() || t("contacts.fieldAddress")}
          value={entry.address}
          note={entry.is_primary ? t("contacts.addressPrimary") : undefined}
          actions={[
            {
              id: "main",
              label: t("contacts.addressMakePrimary"),
              group: "primary",
              allowed: !entry.is_primary,
              disabled: update.isPending,
              onSelect: () => void update.mutateAsync({ addressId: entry.id, is_primary: true }).catch(onError),
            },
            {
              id: "remove",
              label: t("contacts.addressRemove", { address: entry.address }),
              group: "danger",
              allowed: true,
              destructive: true,
              disabled: remove.isPending,
              onSelect: () => void remove.mutateAsync(entry.id).catch(onError),
            },
          ]}
        />
      ))}

      {adding ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-address-label">
              {t("contacts.fieldLabel")}
            </Label>
            <Input
              id="new-address-label"
              value={draftLabel}
              maxLength={80}
              placeholder={t("contacts.addressLabelPlaceholder")}
              autoComplete="off"
              onChange={(event) => setDraftLabel(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-address">
              {t("contacts.fieldAddress")}
            </Label>
            <Input
              id="new-address"
              value={draftAddress}
              maxLength={500}
              placeholder={t("contacts.addressPlaceholder")}
              autoComplete="off"
              onChange={(event) => setDraftAddress(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={add.isPending || draftAddress.trim().length === 0}
              onClick={() => { void submit(); }}
            >
              {t("contacts.add")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAdding(false);
                setDraftLabel("");
                setDraftAddress("");
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAdding(true)}>
          <Plus strokeWidth={1.75} aria-hidden />
          {t("contacts.addressAddAnother")}
        </Button>
      )}
    </div>
  );
}
