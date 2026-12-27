"use client";

import { toast } from "sonner";

import { MenuRow } from "@/components/for-you/menu-row";
import { Section } from "@/components/for-you/section";
import { useT } from "@/i18n/provider";
import { useUpdateConversation } from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { useSpamReview } from "@/lib/api/for-you";
import type { SpamReviewItem } from "@/lib/api/types";
import { contactDisplayName } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #342: spam marks that do not look like spam. A marked conversation is silent
 * everywhere else, so after a slip a customer keeps texting nobody. Absent on
 * almost every day.
 */
export function SpamReviewSection() {
  const t = useT();
  const items = useSpamReview().data?.data ?? [];
  if (items.length === 0) return null;
  return (
    <Section label={t("inbox.forYouSectionSpamReview")} figure={items.length}>
      {items.map((item) => (
        <SpamReviewRow key={item.conversation_id} item={item} />
      ))}
    </Section>
  );
}

function SpamReviewRow({ item }: { item: SpamReviewItem }) {
  const t = useT();
  const update = useUpdateConversation(item.conversation_id);
  // Which signal raised it: "you texted them first" reads as the slip it probably is.
  const others = item.sustained
    ? t("inbox.forYouSpamWhySustained", { when: formatTimestamp(item.last_inbound_at, { style: "long", t }) })
    : t("inbox.forYouSpamWhyCount", { count: item.inbound_since });
  const answer = (change: { is_spam: false } | { spam_reviewed: true }, done: string, failed: string) =>
    update.mutate(change, {
      onSuccess: () => toast.success(done),
      onError: (error) => toast.error(error instanceof ApiError ? error.message : failed),
    });
  return (
    <MenuRow
      conversationId={item.conversation_id}
      title={contactDisplayName(item.contact, t)}
      detail={item.we_texted_them ? t("inbox.forYouSpamWhyTexted") : others}
      busy={update.isPending}
      actions={[
        {
          id: "not_spam",
          label: t("inbox.forYouNotSpam"),
          onSelect: () => answer({ is_spam: false }, t("inbox.forYouBackInInbox"), t("inbox.forYouUndoMarkFailed")),
        },
        {
          id: "still_spam",
          label: t("inbox.forYouStillSpam"),
          onSelect: () => answer({ spam_reviewed: true }, t("inbox.forYouLeftAsSpam"), t("inbox.forYouSaveFailed")),
        },
      ]}
    />
  );
}
