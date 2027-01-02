import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabSignUp");

export default function SignupTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
