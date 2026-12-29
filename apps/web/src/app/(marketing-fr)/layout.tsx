import { MarketingShell } from "@/components/marketing/shell";
import { RootDocument } from "../root-document";

export { metadata, viewport } from "../root-document";

export default function MarketingFrLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <RootDocument locale="fr-CA" marketing>
      <MarketingShell locale="fr-CA">{children}</MarketingShell>
    </RootDocument>
  );
}
