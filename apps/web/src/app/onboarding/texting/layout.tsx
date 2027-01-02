import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabHowYoullText");

export default function TextingStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
