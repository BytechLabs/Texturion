import { MarketingShell } from "@/components/marketing/shell";
import { RootDocument } from "../root-document";

export { metadata, viewport } from "../root-document";

export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <RootDocument marketing>
      <MarketingShell locale="en">{children}</MarketingShell>
    </RootDocument>
  );
}
