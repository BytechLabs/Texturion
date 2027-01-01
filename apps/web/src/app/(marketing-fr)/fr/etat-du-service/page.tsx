import type { Metadata } from "next";

import { StatusPageBody } from "@/components/marketing/status-page";
import { statusFr } from "@/i18n/marketing/status";
import { buildMetadata } from "@/lib/marketing/seo";

const PATH = "/fr/etat-du-service";

export const metadata: Metadata = buildMetadata({
  title: statusFr.metadataTitle,
  description: statusFr.metadataDescription,
  path: PATH,
});

// Like /status: the live line is read on every visit.
export const dynamic = "force-dynamic";

export default function EtatDuServicePage() {
  return <StatusPageBody locale="fr-CA" />;
}
