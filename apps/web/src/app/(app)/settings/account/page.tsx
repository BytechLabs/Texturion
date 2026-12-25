"use client";

import { CalendarSection } from "@/components/settings/calendar-section";
import { LeavingCard } from "@/components/settings/leaving-card";
import { ProfileCard } from "@/components/settings/profile-card";
import { SettingsPage } from "@/components/settings/section";
import { SignInCard } from "@/components/settings/sign-in-card";
import { useT } from "@/i18n/provider";

/** /settings/account: everything that belongs to you and not to the workspace. */
export default function AccountSettingsPage() {
  const t = useT();
  return (
    <SettingsPage title={t("account.title")}>
      <div className="space-y-6">
        <ProfileCard />
        <SignInCard />
        <CalendarSection />
        <LeavingCard />
      </div>
    </SettingsPage>
  );
}
