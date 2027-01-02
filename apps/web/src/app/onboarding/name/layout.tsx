import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabBusinessName");

export default function NameStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
