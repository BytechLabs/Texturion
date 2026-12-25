"use client";

import { isTransferOpen } from "@/components/settings/number-list";
import { PortCard } from "@/components/settings/port-card";
import { LoadError } from "@/components/ui/load-error";
import { usePortRequests } from "@/lib/api/porting";
import type { Country, PhoneNumberSummary } from "@/lib/api/types";

/**
 * The transfers still on their way (PORTING.md §8.2), each as a calm 4-step
 * tracker, live via the `port.updated` broadcast. A finished one is a number
 * like any other and has its own card.
 */
export function PortSection({
  country,
  numbers,
}: {
  country: Country;
  numbers: readonly PhoneNumberSummary[];
}) {
  const ports = usePortRequests();

  if (ports.isError) return <LoadError onRetry={() => void ports.refetch()} />;

  const open = (ports.data?.data ?? []).filter((port) =>
    isTransferOpen(port, numbers),
  );
  if (open.length === 0) return null;
  return (
    <div className="space-y-6">
      {open.map((port) => (
        <PortCard key={port.id} port={port} country={country} />
      ))}
    </div>
  );
}
