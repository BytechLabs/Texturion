"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";

interface LinkInvite {
  company_name: string | null;
  invited_by: string | null;
}

/** Null is a link that was used, replaced, cancelled or ran out. */
async function readInvite(token: string): Promise<LinkInvite | null> {
  const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  const response = await fetch(`${base}/invite/${encodeURIComponent(token)}`, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("invite unavailable");
  return (await response.json()) as LinkInvite;
}

/** What somebody sees first when the boss texted them a link and they have no account yet (D223). */
export function InviteLinkIntro({ token }: { token: string }) {
  const t = useT();
  const invite = useQuery({
    queryKey: ["invite-link", token],
    queryFn: () => readInvite(token),
    staleTime: Infinity,
  });

  if (invite.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label={t("onboarding.openingInvite")}>
        <Skeleton className="h-7 w-44" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (invite.isError) return <LoadError onRetry={() => void invite.refetch()} />;
  if (!invite.data) {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("onboarding.inviteNotFoundTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("onboarding.inviteLinkGone")}</p>
      </div>
    );
  }

  const company = invite.data.company_name ?? t("onboarding.aLoonextWorkspace");
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight break-words">
        {invite.data.invited_by
          ? t("onboarding.invitedByTo", { name: invite.data.invited_by, company })
          : t("onboarding.inviteBannerAria", { company })}
      </h1>
      <div className="flex flex-col gap-3">
        <Button asChild>
          <Link href={`/signup?next=${next}`}>{t("onboarding.createAccountToJoin")}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={`/login?next=${next}`}>{t("onboarding.haveAccountLogIn")}</Link>
        </Button>
      </div>
    </div>
  );
}
