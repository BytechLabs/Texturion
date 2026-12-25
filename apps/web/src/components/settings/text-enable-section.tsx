"use client";

import { NEEDS_YOU_ANCHOR } from "@/components/registration/needs-you";
import {
  bannerNumberFirst,
  isLandlineOrderOpen,
  landlineNeedsSomebody,
} from "@/components/settings/number-list";
import { TextEnableCard } from "@/components/settings/text-enable-card";
import { LoadError } from "@/components/ui/load-error";
import { useTextEnablements } from "@/lib/api/text-enablement";
import type { NeedsYou } from "@/lib/api/types";

/**
 * The landlines still waiting for the carrier to add texting. Once it is on,
 * the landline is a number like any other and has its own row.
 */
export function TextEnableSection({
  waitsForSomebody = false,
  needs,
}: {
  waitsForSomebody?: boolean;
  needs?: NeedsYou | null;
}) {
  const enablements = useTextEnablements();

  if (enablements.isError) {
    return waitsForSomebody ? null : <LoadError onRetry={() => void enablements.refetch()} />;
  }

  const open = bannerNumberFirst(enablements.data?.data ?? [], needs).filter(
    (order) =>
      isLandlineOrderOpen(order) && landlineNeedsSomebody(order) === waitsForSomebody,
  );
  if (open.length === 0) return null;
  return (
    <div className="space-y-6">
      {open.map((order) => (
        <TextEnableCard
          key={order.id}
          order={order}
          anchor={order.phone_e164 === needs?.number ? NEEDS_YOU_ANCHOR : undefined}
        />
      ))}
    </div>
  );
}
