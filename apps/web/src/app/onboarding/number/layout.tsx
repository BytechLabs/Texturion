import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabYourNumber");

export default function NumberStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
