import type { Metadata } from "next";

import { EN } from "@/i18n/catalog";

export const metadata: Metadata = {
  title: EN.onboarding.tabClosed,
};

export default function ClosedWorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
