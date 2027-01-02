import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabSetNewPassword");

export default function UpdatePasswordTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
