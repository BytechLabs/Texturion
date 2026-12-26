import { notFound } from "next/navigation";

import { isUuid } from "@/lib/uuid";

/** The page is a client component, so the id is checked here, before it renders. */
export default async function ContactLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return children;
}
