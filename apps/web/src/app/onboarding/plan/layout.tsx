import { tabTitle } from "@/i18n/tab-title";

export const generateMetadata = () => tabTitle("tabChoosePlan");

export default function PlanStepTitleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
