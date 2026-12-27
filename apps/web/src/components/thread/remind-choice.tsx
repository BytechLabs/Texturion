import { QUOTE_REMINDER_DAYS } from "@loonext/shared";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";

/** Whether a quote reminds the customer by itself while they haven't answered (D274). */
export function RemindChoice({ id, checked, onCheckedChange }: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const t = useT();
  const [first, last] = QUOTE_REMINDER_DAYS;
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next === true)}
        className="mt-0.5"
      />
      <Label htmlFor={id} className="block text-sm leading-snug font-normal">
        {t("quotes.remindChoice", { first: String(first), last: String(last) })}
      </Label>
    </div>
  );
}
