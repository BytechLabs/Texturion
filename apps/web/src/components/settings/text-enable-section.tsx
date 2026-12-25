"use client";

import { isLandlineOrderOpen } from "@/components/settings/number-list";
import { TextEnableCard } from "@/components/settings/text-enable-card";
import { LoadError } from "@/components/ui/load-error";
import { useTextEnablements } from "@/lib/api/text-enablement";

/**
 * The landlines still waiting for the carrier to add texting. Once it is on,
 * the landline is a number like any other and has its own card.
 */
export function TextEnableSection() {
  const enablements = useTextEnablements();

  if (enablements.isError) {
    return <LoadError onRetry={() => void enablements.refetch()} />;
  }

  const open = (enablements.data?.data ?? []).filter(isLandlineOrderOpen);
  if (open.length === 0) return null;
  return (
    <div className="space-y-6">
      {open.map((order) => (
        <TextEnableCard key={order.id} order={order} />
      ))}
    </div>
  );
}
