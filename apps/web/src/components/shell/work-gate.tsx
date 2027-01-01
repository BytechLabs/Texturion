"use client";

import { roleHasCapability } from "@loonext/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useActiveCompany } from "@/lib/company/provider";

/** What isn't about customers, and answers for itself who may see it. */
const OPEN_TO_ALL = ["/settings", "/ownership", "/trash"];
/** Where LandingGate sends them on from. */
const LANDINGS = new Set(["/inbox", "/for-you"]);

/**
 * D335: a link to a task or a conversation says so when it is opened by somebody whose
 * role has no customers in it, instead of blaming their connection for the refusal.
 */
export function WorkGate({ children }: Readonly<{ children: React.ReactNode }>) {
  const t = useT();
  const pathname = usePathname();
  const { role } = useActiveCompany();
  const isOpen = OPEN_TO_ALL.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  if (isOpen || roleHasCapability(role, "conversations.read")) return children;
  if (LANDINGS.has(pathname)) return null;
  return (
    <PageFrame className="space-y-6">
      <PageHeader title={t("appShell.gateNoAccessToPage")} description={t("appShell.gateNoAccessBody")} />
      <Button asChild variant="outline">
        <Link href="/settings">{t("appShell.gateBackToSettings")}</Link>
      </Button>
    </PageFrame>
  );
}
