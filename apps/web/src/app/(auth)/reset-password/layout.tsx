import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabResetPassword");

export default function ResetPasswordTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
