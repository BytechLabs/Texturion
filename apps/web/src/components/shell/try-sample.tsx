"use client";

import { usePathname } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { APP_LINKS, appLink } from "@/lib/marketing/site";
import { isTrying } from "@/lib/try/host";
import { isInSample } from "@/lib/try/pages";

/** D340: says that this is a sample, and is the way to a workspace of one's own. */
export function TryBanner() {
  const t = useT();
  if (!isTrying()) return null;
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-app-line bg-app-paper px-4 py-2">
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-app-ink">{t("try.sample")}</p>
      <Button asChild size="sm" variant="outline">
        <a href={appLink(APP_LINKS.signup, t.locale)}>{t("try.signUp")}</a>
      </Button>
    </div>
  );
}

export function TryGate({ children }: Readonly<{ children: React.ReactNode }>) {
  const t = useT();
  const pathname = usePathname();
  if (!isTrying() || isInSample(pathname)) return children;
  return (
    <PageFrame>
      <PageHeader title={t("try.pageNotHere")} description={t("try.pageNotHereBody")} />
    </PageFrame>
  );
}
