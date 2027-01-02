import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabPortYourNumber");

export default function PortStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
