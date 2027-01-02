import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabSignIn");

export default function LoginTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
