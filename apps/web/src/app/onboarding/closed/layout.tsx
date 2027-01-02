import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabClosed");

export default function ClosedWorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
