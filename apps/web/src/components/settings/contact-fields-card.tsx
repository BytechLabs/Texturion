"use client";

import { CONTACT_FIELD_KINDS, CONTACT_FIELDS_CAP, CONTACT_FIELDS_COPY, contactFieldKey } from '@loonext/shared';
import type { ContactFieldKind } from '@loonext/shared';
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { useContactFields, useSaveContactFields } from '@/lib/api/contact-fields';
import type { ContactFieldDef } from '@/lib/api/contact-fields';
import { ApiError } from "@/lib/api/error";

const KIND_LABELS: Record<ContactFieldKind, MessageKey> = {
  text: "settings.contactFieldKindText",
  number: "settings.contactFieldKindNumber",
  date: "settings.contactFieldKindDate",
  select: "settings.contactFieldKindSelect",
  checkbox: "settings.contactFieldKindCheckbox",
};

/** #291: the fields a workspace adds to every contact. A row opens what can be done with one. */
export function ContactFieldsCard() {
  const t = useT();
  const query = useContactFields();
  /** The field that is open, or "new". */
  const [editing, setEditing] = useState<ContactFieldDef | "new" | null>(null);
  const [removing, setRemoving] = useState<ContactFieldDef | null>(null);
  const save = useSaveContactFields();

  const fields = query.data?.data ?? [];
  const cap = query.data?.cap ?? CONTACT_FIELDS_CAP;

  function remove() {
    save.mutate(
      fields.filter((field) => field.key !== removing?.key),
      {
        onSuccess: () => setRemoving(null),
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError ? cause.message : t("settings.contactFieldsSaveFailed"),
          ),
      },
    );
  }

  let content;
  if (query.data) {
    content = (
      <div className="space-y-4">
        {fields.length > 0 && (
          <div className="-mt-3 divide-y divide-border-subtle">
            {fields.map((field) => (
              <ItemRow
                key={field.key}
                title={field.label}
                detail={t(KIND_LABELS[field.kind])}
                onOpen={() => setEditing(field)}
              />
            ))}
          </div>
        )}
        {fields.length < cap ? (
          <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
            <Plus strokeWidth={1.75} aria-hidden />
            {t("settings.contactFieldsAdd")}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(CONTACT_FIELDS_COPY.cap_reached, { count: String(cap) })}
          </p>
        )}
      </div>
    );
  } else if (query.isError) {
    content = <LoadError variant="inline" onRetry={() => void query.refetch()} />;
  } else {
    content = <Skeleton className="h-24 w-full" />;
  }

  return (
    <SettingsCard
      id="contact-fields"
      title={t(CONTACT_FIELDS_COPY.heading)}
      description={fields.length === 0 ? t(CONTACT_FIELDS_COPY.intro) : undefined}
    >
      {content}
      <Dialog open={editing !== null} onOpenChange={() => setEditing(null)}>
        {editing !== null && (
          <FieldDialog
            field={editing === "new" ? null : editing}
            others={fields.filter((field) => field !== editing)}
            onClose={() => setEditing(null)}
            onSave={(edited) =>
              save.mutateAsync(
                editing === "new"
                  ? [...fields, edited]
                  : fields.map((field) => (field.key === edited.key ? edited : field)),
              )
            }
            onRemove={() => {
              setEditing(null);
              if (editing !== "new") setRemoving(editing);
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={() => setRemoving(null)}
        title={t("settings.contactFieldRemoveTitle", { name: removing?.label ?? "" })}
        description={t(CONTACT_FIELDS_COPY.delete_warning)}
        confirmLabel={t("settings.contactFieldsRemove")}
        pending={save.isPending}
        onConfirm={remove}
      />
    </SettingsCard>
  );
}

/** One field: what it is called, and its choices. The kind is asked only for a new one. */
function FieldDialog({
  field,
  others,
  onClose,
  onSave,
  onRemove,
}: {
  field: ContactFieldDef | null;
  others: ContactFieldDef[];
  onClose: () => void;
  onSave: (field: ContactFieldDef) => Promise<unknown>;
  onRemove: () => void;
}) {
  const t = useT();
  const [label, setLabel] = useState(field?.label ?? "");
  const [kind, setKind] = useState<ContactFieldKind>(field?.kind ?? "text");
  const [choices, setChoices] = useState((field?.options ?? []).join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function save() {
    // Answers are stored under the key, so a saved field keeps its own when it is renamed.
    const key = field?.key ?? contactFieldKey(label);
    if (key === null || label.trim() === "") {
      setError(t("settings.contactFieldsNeedName"));
      return;
    }
    if (others.some((other) => other.key === key)) {
      setError(t("settings.contactFieldsNameTaken"));
      return;
    }
    const options = choices.split("\n").map((line) => line.trim()).filter(Boolean);
    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        key,
        label: label.trim(),
        kind,
        options: kind === "select" ? options : null,
      });
      onClose();
    } catch (error_) {
      setError(error_ instanceof ApiError ? error_.message : t("settings.contactFieldsSaveFailed"));
      setIsSaving(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md" {...(field && { "aria-describedby": undefined })}>
      <DialogHeader>
        <DialogTitle>{field?.label ?? t("settings.contactFieldsAdd")}</DialogTitle>
        {/* Said while somebody is deciding what a field is for. */}
        {field === null && (
          <DialogDescription>{t(CONTACT_FIELDS_COPY.privacy)}</DialogDescription>
        )}
      </DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="field-label">{t("settings.contactFieldLabelLabel")}</Label>
          <Input
            id="field-label"
            value={label}
            maxLength={80}
            placeholder={t("settings.contactFieldLabelPlaceholder")}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        {field === null && (
          <div className="space-y-2">
            <Label htmlFor="field-kind">{t("settings.contactFieldKindLabel")}</Label>
            <SimpleSelect
              id="field-kind"
              className="w-full"
              value={kind}
              onValueChange={(next) => setKind(next as ContactFieldKind)}
              options={CONTACT_FIELD_KINDS.map((value) => ({
                value,
                label: t(KIND_LABELS[value]),
              }))}
            />
          </div>
        )}
        {kind === "select" && (
          <div className="space-y-2">
            <Label htmlFor="field-options">{t("settings.contactFieldChoicesLabel")}</Label>
            <Textarea
              id="field-options"
              rows={4}
              value={choices}
              placeholder={t("settings.contactFieldChoicesPlaceholder")}
              onChange={(event) => setChoices(event.target.value)}
            />
          </div>
        )}
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          {field !== null && (
            <Button
              type="button"
              variant="outline"
              className="text-destructive hover:text-destructive sm:mr-auto"
              onClick={onRemove}
            >
              {t("settings.contactFieldsRemove")}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? t("common.saving") : t("common.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
