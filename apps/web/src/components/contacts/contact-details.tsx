"use client";

import { ArrowUpRight, Copy, MessageSquare, MoreHorizontal, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { usePlaceCall } from "@/components/calls/call-button";
import { Button } from "@/components/ui/button";
import { useCopyPhoneNumber } from "@/components/ui/copyable-phone-number";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useContactFields } from "@/lib/api/contact-fields";
import type { ContactFieldDef } from "@/lib/api/contact-fields";
import type { ContactDetail } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { useCanReachCustomers, useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";
import { formatScheduledTime, formatWallPeriod } from "@/lib/format/time";

import { otherAddresses } from "./address-list";
import { EditContactDialog } from "./edit-contact-dialog";

/** What their clock says, when it doesn't say the same as ours. */
export function useClockThere(contact: ContactDetail): string | null {
  const { locale } = useT();
  if (!contact.timezone_resolved) return null;
  const now = new Date().toISOString();
  const theirs = formatScheduledTime(now, locale, contact.timezone_resolved);
  return theirs === formatScheduledTime(now, locale) ? null : theirs;
}

/** An answer the way the form words it. */
function answerOf(field: ContactFieldDef, value: string | undefined, t: Translate): string | undefined {
  if (field.kind === "checkbox") {
    if (value === "yes") return t("contacts.yes");
    return value === "no" ? t("contacts.no") : undefined;
  }
  if (field.kind === "date" && value) {
    return formatWallPeriod(value, "week", t.locale);
  }
  return value;
}

/** What is known about a customer, to read. Changing any of it is behind Edit. */
export function ContactDetails({
  contact,
  editing,
  onEditingChange,
}: {
  contact: ContactDetail;
  /** What `?edit=` asks for: `details`, or `timezone` to go straight to their clock. */
  editing: string | null;
  onEditingChange: (open: boolean) => void;
}) {
  const t = useT();
  const fields = useContactFields().data?.data ?? [];
  const answers = contact.custom_fields ?? {};
  const tags = contact.tags ?? [];
  const canWrite = useCanWrite();

  return (
    <section className={cn("space-y-1", !canWrite && "has-[dl:empty]:hidden")}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{t("appShell.contactDetailsCard")}</h2>
        {canWrite && (
          <Button variant="outline" size="sm" onClick={() => onEditingChange(true)}>
            {t("appShell.contactEditAction")}
          </Button>
        )}
      </div>
      <dl>
        <Detail label={t("appShell.contactBusiness")} value={contact.business_name} />
        {(contact.phones ?? []).map((entry) => (
          <OtherNumber key={entry.id} contactId={contact.id} entry={entry} />
        ))}
        <Address label={t("appShell.contactAddress")} address={contact.address} />
        {otherAddresses(contact).map((entry) => (
          <Address
            key={entry.id}
            label={entry.label?.trim() || t("appShell.contactAddress")}
            address={entry.address}
          />
        ))}
        <Detail
          label={t("appShell.contactEmail")}
          value={contact.email}
          href={contact.email ? `mailto:${contact.email.trim()}` : undefined}
        />
        <Detail label={t("appShell.contactNotes")} value={contact.notes} />
        {fields.map((field) => (
          <Detail key={field.key} label={field.label} value={answerOf(field, answers[field.key], t)} />
        ))}
        {tags.length > 0 && (
          <Row label={t("contacts.contactTagsCard")}>
            <span className="flex flex-wrap gap-1.5 pt-1">
              {tags.map((tag) => (
                <span key={tag.id} className="rounded-full bg-secondary px-2.5 py-1 text-xs text-secondary-foreground">
                  {tag.name}
                </span>
              ))}
            </span>
          </Row>
        )}
      </dl>
      {canWrite && (
        <EditContactDialog
          contact={contact}
          open={editing !== null}
          atTimezone={editing === "timezone"}
          onOpenChange={onEditingChange}
        />
      )}
    </section>
  );
}

/** A small grey label over what it names. */
function Row({
  label,
  trailing,
  className,
  children,
}: {
  label: string;
  trailing?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2", className)}>
      <dt className="text-[13px] text-app-muted">{label}</dt>
      <dd className="col-start-1 text-sm break-words whitespace-pre-line">{children}</dd>
      {trailing && <dd className="col-start-2 row-span-2 row-start-1 self-center">{trailing}</dd>}
    </div>
  );
}

/** Nothing at all when it isn't filled in. `href` makes the whole line open it. */
function Detail({
  label,
  value,
  href,
  isNewTab = false,
}: {
  label: string;
  value: string | null | undefined;
  href?: string;
  isNewTab?: boolean;
}) {
  const text = value?.trim();
  if (!text) return null;
  if (!href) return <Row label={label}>{text}</Row>;
  return (
    <Row
      label={label}
      className="relative -mx-2 rounded-md px-2 transition-colors duration-150 ease-out hover:bg-accent/50"
      trailing={<ArrowUpRight className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />}
    >
      <a
        href={href}
        {...(isNewTab && { target: "_blank", rel: "noopener noreferrer" })}
        className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        {text}
      </a>
    </Row>
  );
}

function Address({ label, address }: { label: string; address: string | null | undefined }) {
  const query = new URLSearchParams({ api: "1", query: address?.trim() ?? "" });
  return (
    <Detail label={label} value={address} href={`https://www.google.com/maps/search/?${query}`} isNewTab />
  );
}

function OtherNumber({
  contactId,
  entry,
}: {
  contactId: string;
  entry: NonNullable<ContactDetail["phones"]>[number];
}) {
  const t = useT();
  const router = useRouter();
  const { place, busy } = usePlaceCall();
  const copy = useCopyPhoneNumber();
  const number = formatPhone(entry.phone_e164);
  const canReach = useCanReachCustomers();
  const reachable = canReach && !entry.opted_out;
  return (
    <Row
      label={entry.label?.trim() || t("contacts.fieldPhone")}
      trailing={
        <RecordOverflowMenu
          label={t("recordMenu.moreActionsFor", { name: number })}
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={t("recordMenu.moreActionsFor", { name: number })} className="tap-target -mr-2">
              <MoreHorizontal strokeWidth={1.75} aria-hidden />
            </Button>
          }
          actions={[
            {
              id: "text",
              label: t("recordMenu.text"),
              icon: MessageSquare,
              group: "primary",
              allowed: reachable,
              onSelect: () =>
                router.push(`/inbox/new?contact=${contactId}&number=${encodeURIComponent(entry.phone_e164)}`),
            },
            {
              id: "call",
              label: t("recordMenu.call"),
              icon: Phone,
              group: "primary",
              allowed: reachable,
              disabled: busy,
              onSelect: () => place({ contactId, contactPhoneE164: entry.phone_e164, contactName: number }),
            },
            {
              id: "copy",
              label: t("recordMenu.copyNumber"),
              icon: Copy,
              group: "primary",
              allowed: true,
              onSelect: () => void copy(entry.phone_e164),
            },
          ]}
        />
      }
    >
      <span className="tabular-nums">{number}</span>
      {entry.opted_out && <span className="block text-[13px] text-app-muted">{t("contacts.phoneOptedOut")}</span>}
    </Row>
  );
}
