"use client";

import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import { useBlockedNumber } from "@/components/blocked/block-number";

/** What is unusual about a customer, beside their name in any list of people. */
export function ContactSigns({ contact }: { contact: { phone_e164: string; opted_out?: boolean } }) {
  const { blocked } = useBlockedNumber(contact.phone_e164);
  return (
    <>
      {blocked && <BlockedBadge />}
      {contact.opted_out && <OptedOutBadge />}
    </>
  );
}
