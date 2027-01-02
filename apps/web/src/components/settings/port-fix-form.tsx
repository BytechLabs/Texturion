"use client";

import {
  needsTransferPin,
  readRejection,
  RESUBMISSION_WAIT_KEY,
} from "@loonext/shared";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  DOCUMENT_KINDS,
  hasUsableDocument,
  PortDocuments,
} from "@/components/settings/port-documents-form";
import type { SentDocuments } from "@/components/settings/port-documents-form";
import { RefusedHelp } from "@/components/settings/rejection-notice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import {
  useResubmitPortRequest,
  useUpdatePortRequest,
  useUploadPortDocuments,
} from "@/lib/api/porting";
import type { Country, PortRequest, UpdatePortRequestInput } from "@/lib/api/types";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface FieldSpec {
  key: keyof UpdatePortRequestInput;
  label: (country: Country) => MessageKey;
  autoComplete?: string;
}

const FIELDS: FieldSpec[] = [
  {
    key: "entity_name",
    label: () => "settingsMore.portFixEntityName",
    autoComplete: "organization",
  },
  {
    key: "auth_person_name",
    label: () => "settingsMore.portFixAuthPerson",
    autoComplete: "name",
  },
  {
    key: "account_number",
    label: () => "settingsMore.portFixAccountNumber",
    autoComplete: "off",
  },
  {
    key: "pin_passcode",
    label: () => "settingsMore.startPortTransferPin",
    autoComplete: "off",
  },
  {
    key: "service_street",
    label: () => "settingsMore.portFixServiceStreet",
    autoComplete: "street-address",
  },
  {
    key: "service_locality",
    label: () => "settingsMore.portFixCity",
    autoComplete: "address-level2",
  },
  {
    key: "service_admin_area",
    label: (c) =>
      c === "US" ? "settingsMore.portFixState" : "settingsMore.portFixProvince",
    autoComplete: "address-level1",
  },
  {
    key: "service_postal_code",
    label: (c) =>
      c === "US" ? "settingsMore.portFixZip" : "settingsMore.portFixPostalCode",
    autoComplete: "postal-code",
  },
];

function initialValues(port: PortRequest): Record<string, string> {
  return {
    entity_name: port.entity_name,
    auth_person_name: port.auth_person_name,
    account_number: "",
    pin_passcode: "",
    service_street: port.service_street,
    service_locality: port.service_locality,
    service_admin_area: port.service_admin_area,
    service_postal_code: port.service_postal_code,
  };
}

/** What to do about each thing the carrier turned down, by the field or file it is about. */
export function portFixes(port: PortRequest): Map<string, MessageKey> {
  return new Map(
    readRejection("port", port.rejection_reason).known.flatMap(({ field, fixKey }) =>
      field ? [[field, fixKey] as const] : [],
    ),
  );
}

/** A carrier turns down an address as a whole, and we only know to point at its first line. */
const ADDRESS_REST = ["service_locality", "service_admin_area", "service_postal_code"];

/**
 * What the form opens on: everything refused or still missing. The rest is right, and waits
 * behind one line. Null when the refusal names nothing in the form, which then shows it all.
 */
function whatToFix(port: PortRequest): ReadonlySet<string> | null {
  const fixes = portFixes(port);
  if (fixes.size === 0) return null;
  return new Set([
    ...fixes.keys(),
    ...(fixes.has("service_street") ? ADDRESS_REST : []),
    ...(port.has_account_number ? [] : ["account_number"]),
    ...(needsTransferPin(port) && !port.has_pin ? ["pin_passcode"] : []),
    ...missingDocuments(port),
  ]);
}

function missingDocuments(port: PortRequest) {
  return [...(port.has_loa ? [] : ["loa"]), ...(port.has_invoice ? [] : ["invoice"])];
}

/** What was refused, open at the first of it, with the rest of the transfer behind one line. */
export function PortFixDialog({
  port,
  open,
  onOpenChange,
}: {
  port: PortRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  // Held here, so closing the form to look for something doesn't ask for a file twice.
  const [sent, setSent] = useState<SentDocuments>({});
  const [target] = [...portFixes(port).keys(), ...missingDocuments(port)];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          const input = target
            ? (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
                `[name="${CSS.escape(target)}"]`,
              )
            : null;
          if (!input) return;
          event.preventDefault();
          input.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "center" });
          input.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("settingsMore.portFixResubmitAction")}</DialogTitle>
        </DialogHeader>
        <PortFixForm port={port} sent={sent} onSent={setSent} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PortFixForm({
  port,
  sent,
  onSent,
  onClose,
}: {
  port: PortRequest;
  sent: SentDocuments;
  onSent: (sent: SentDocuments) => void;
  onClose: () => void;
}) {
  const t = useT();
  const update = useUpdatePortRequest(port.id);
  const resubmit = useResubmitPortRequest(port.id);
  const upload = useUploadPortDocuments(port.id);
  const [values, setValues] = useState<Record<string, string>>(() =>
    initialValues(port),
  );
  const [error, setError] = useState<string | null>(null);
  // What to fix is read once: a missing file that has been added stays where it was.
  const [view, setView] = useState(() => ({ toFix: whatToFix(port), showsRest: false }));
  const { toFix, showsRest } = view;
  const restId = useId();

  const fixes = portFixes(port);
  const hasDocuments = port.has_loa && port.has_invoice;
  const hasUsableDocuments = DOCUMENT_KINDS.every((kind) =>
    hasUsableDocument(port, kind, sent, fixes.has(kind)),
  );
  const fields = FIELDS.filter(
    ({ key }) => key !== "pin_passcode" || port.is_wireless || fixes.has(key),
  );
  // These two are never sent back to us, so an empty box keeps what is saved. Not once it
  // was turned down: the same wrong one would go out again.
  const isOnFile = (key: string) =>
    !fixes.has(key) &&
    ((key === "account_number" && port.has_account_number) ||
      (key === "pin_passcode" && port.has_pin));
  const isPinOptional = !fixes.has("pin_passcode") && !needsTransferPin(port);
  const maySkip = (key: string) => isOnFile(key) || (key === "pin_passcode" && isPinOptional);

  function set(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setError(null);
  }

  async function onResubmit() {
    setError(null);
    const patch: UpdatePortRequestInput = {};
    for (const { key, label } of fields) {
      const value = values[key]?.trim() ?? "";
      if (value) {
        patch[key] = value as never;
      } else if (!maySkip(key)) {
        setError(t("settingsMore.portFixRequired", { field: t(label(port.country)) }));
        return;
      }
    }

    try {
      await update.mutateAsync(patch);
      await resubmit.mutateAsync();
      toast.success(t("settingsMore.portFixResubmitted"));
      onClose();
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("settingsMore.portFixResubmitFailed"),
      );
    }
  }

  const busy = update.isPending || resubmit.isPending;

  const part = (isShown: (key: string) => boolean) => {
    const inputs = fields.filter(({ key }) => isShown(key));
    const kinds = DOCUMENT_KINDS.filter(isShown);
    return (
      <>
        {inputs.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {inputs.map((field) => {
              const fix = fixes.get(field.key);
              return (
                <div key={field.key} className="space-y-1.5">
                  <Label htmlFor={`fix-${field.key}`}>
                    {t(
                      field.key === "pin_passcode" && isPinOptional
                        ? "settingsMore.transferPinIfAny"
                        : field.label(port.country),
                    )}
                  </Label>
                  <Input
                    id={`fix-${field.key}`}
                    name={field.key}
                    value={values[field.key] ?? ""}
                    onChange={(e) => set(field.key, e.target.value)}
                    autoComplete={field.autoComplete}
                    required={!maySkip(field.key)}
                    aria-invalid={fix ? true : undefined}
                    aria-describedby={fix ? `fix-${field.key}-help` : undefined}
                    placeholder={
                      isOnFile(field.key) ? t("settingsMore.portFixAccountOnFile") : undefined
                    }
                  />
                  {fix && <RefusedHelp id={`fix-${field.key}-help`}>{t(fix)}</RefusedHelp>}
                </div>
              );
            })}
          </div>
        )}
        {kinds.length > 0 && (
          <PortDocuments
            port={port}
            upload={upload}
            sent={sent}
            onSent={onSent}
            fixes={new Map([...fixes].map(([field, key]) => [field, t(key)]))}
            kinds={kinds}
          />
        )}
      </>
    );
  };

  return (
    <>
      {part((key) => toFix?.has(key) ?? true)}

      {toFix && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={showsRest}
            aria-controls={restId}
            onClick={() => setView({ toFix, showsRest: !showsRest })}
          >
            {t("settingsMore.portOtherDetails")}
            <ChevronDown
              className={cn("transition-transform duration-150", showsRest && "rotate-180")}
              aria-hidden
            />
          </Button>
          <div id={restId} hidden={!showsRest} className="mt-4 space-y-4">
            {showsRest && part((key) => !toFix.has(key))}
          </div>
        </div>
      )}

      <p className="text-[13px] text-muted-foreground">
        {t(hasDocuments ? RESUBMISSION_WAIT_KEY.port : "settingsMore.portFixUploadFirst")}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button
          type="button"
          onClick={() => void onResubmit()}
          disabled={busy || upload.isPending || !hasUsableDocuments}
        >
          {busy
            ? t("settingsMore.portFixResubmitting")
            : t("settingsMore.portFixResubmitAction")}
        </Button>
      </DialogFooter>
    </>
  );
}
