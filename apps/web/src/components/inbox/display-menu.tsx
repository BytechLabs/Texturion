"use client";

import {
  DropdownMenuChoiceItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuToggleItem,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";

/** How the list is drawn, for the inbox header's menu. */
export function InboxDisplayItems({
  compact,
  onCompactChange,
  fullList,
  onFullListChange,
}: {
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  fullList: boolean;
  onFullListChange: (fullList: boolean) => void;
}) {
  const t = useT();

  return (
    <>
      <DropdownMenuLabel>{t("inbox.displayOptions")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        aria-label={t("inbox.displayOptions")}
        value={compact ? "compact" : "preview"}
        onValueChange={(value) => onCompactChange(value === "compact")}
      >
        <DropdownMenuChoiceItem value="preview" className="min-h-11 md:min-h-8">
          {t("inbox.displayPreview")}
        </DropdownMenuChoiceItem>
        <DropdownMenuChoiceItem value="compact" className="min-h-11 md:min-h-8">
          {t("inbox.displayCompact")}
        </DropdownMenuChoiceItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator className="hidden lg:block" />
      <DropdownMenuToggleItem className="hidden lg:flex" checked={fullList} onCheckedChange={onFullListChange}>
        {t("inbox.displayListOnly")}
      </DropdownMenuToggleItem>
    </>
  );
}
