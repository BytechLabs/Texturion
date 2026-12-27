"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { CompanyView, RegistrationRow } from "@/lib/api/types";

function field(data: RegistrationRow["data"], key: string): string {
  const value = data?.[key];
  return typeof value === "string" ? value : "";
}

/** What carriers have on file, once there is something on file. */
export function BusinessIdentityCard({
  country,
  brand,
}: {
  country: CompanyView["country"];
  brand: RegistrationRow;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { data } = brand;
  const legalName = brand.sole_proprietor
    ? `${field(data, "firstName")} ${field(data, "lastName")}`.trim()
    : field(data, "companyName");
  const address = ["street", "city", "state", "postalCode"]
    .map((key) => field(data, key))
    .filter(Boolean)
    .join(", ");
  const rows = [
    [t("appShell.workspaceLegalName"), legalName],
    [
      country === "US"
        ? t("appShell.workspaceIdEin")
        : t("appShell.workspaceIdBusinessNumber"),
      brand.sole_proprietor ? "" : field(data, "ein"),
    ],
    [t("appShell.workspaceAddress"), address],
    [t("appShell.workspaceWebsite"), field(data, "website")],
    [t("appShell.workspaceContact"), field(data, "email")],
  ].filter(([, value]) => value !== "");
  if (rows.length === 0) return null;

  return (
    <div id="business-identification">
      <ItemRow
        title={t("appShell.workspaceIdentityTitle")}
        detail={legalName}
        onOpen={() => setOpen(true)}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("appShell.workspaceIdentityTitle")}</DialogTitle>
            <DialogDescription>{t("appShell.workspaceIdentityDescription")}</DialogDescription>
          </DialogHeader>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mb-2 min-w-0 break-words sm:mb-0">{value}</dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <Button asChild variant="outline">
              <Link href="/settings/numbers#us-registration">
                {t("appShell.workspaceManageRegistration")}
              </Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
