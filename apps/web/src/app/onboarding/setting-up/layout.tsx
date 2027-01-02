import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("settingUpTitle");

export default function SettingUpTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
