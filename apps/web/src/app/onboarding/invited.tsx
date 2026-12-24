"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { MyInvite } from "@/lib/api/types";

/** Shown before the setup steps to somebody a team is waiting for. */
export function Invited({
  invites,
  setupHref,
}: {
  invites: MyInvite[];
  setupHref: string;
}) {
  const t = useT();
  return (
    <div className="space-y-8 pt-9">
      <h1 className="app-hero-line">{t("onboarding.invitedTitle")}</h1>
      <div className="flex flex-col gap-3">
        {invites.map((invite, index) => (
          <Button
            key={invite.id}
            asChild
            size="lg"
            variant={index === 0 ? "default" : "outline"}
            className="h-auto min-h-11 whitespace-normal py-2.5"
          >
            <Link href={`/invite/${invite.id}`}>
              {t("onboarding.joinCompany", {
                company: invite.company_name?.trim() || t("onboarding.aLoonextWorkspace"),
              })}
            </Link>
          </Button>
        ))}
        <Button asChild size="lg" variant="ghost">
          <Link href={setupHref}>{t("onboarding.setUpOwnBusiness")}</Link>
        </Button>
      </div>
    </div>
  );
}
