import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabBusinessDetails");

export default function BusinessStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
