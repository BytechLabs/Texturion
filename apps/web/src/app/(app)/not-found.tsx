"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useT } from "@/i18n/provider";

/** A signed-in address that leads nowhere. The sidebar stays in place around it. */
export default function AppNotFound() {
  const t = useT();
  return (
    <EmptyState
      className="min-h-full flex-1"
      title={t("misc.notFoundHeading")}
      action={
        <Button asChild variant="outline" size="sm">
          <Link href="/inbox">{t("thread.backToInbox")}</Link>
        </Button>
      }
    />
  );
}
