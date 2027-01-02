"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import type { NumbersChosen } from "@/lib/api/app-requests";
import type { PhoneNumberSummary } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";

const shownAs = (number: PhoneNumberSummary): string => formatPhone(number.number_e164 ?? "");

/**
 * Which numbers a bot may use. One line on the page that says what is chosen,
 * and opens the choice. "Every number" takes in the ones added later, so the
 * line is there for a workspace with one number, and as plain words for a
 * workspace that has none yet.
 */
export function NumbersRow({ app, numbers, chosen, onChange, disabled }: {
  app: string;
  numbers: PhoneNumberSummary[];
  chosen: NumbersChosen;
  onChange: (chosen: NumbersChosen) => void;
  disabled: boolean;
}) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);

  let summary: string;
  if (chosen.all_numbers) {
    summary = t("connect.numbersEvery");
  } else if (chosen.number_ids.length === 1) {
    const only = numbers.find((number) => number.id === chosen.number_ids[0]);
    summary = only ? shownAs(only) : t("connect.numbersCountOne", { count: 1 });
  } else {
    summary = t("connect.numbersCount", { count: chosen.number_ids.length });
  }

  if (numbers.length === 0) {
    return (
      <p className="mt-6 flex min-h-12 items-center gap-3 border-y border-border text-[15px]">
        <span className="flex-1">{t("connect.numbers")}</span>
        <span className="text-muted-foreground">{summary}</span>
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(true)}
        className="mt-6 flex min-h-12 w-full items-center gap-3 border-y border-border text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <span className="flex-1">{t("connect.numbers")}</span>
        <span className="text-muted-foreground tabular-nums">{summary}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      </button>
      {isOpen && (
        <NumbersChoice
          app={app}
          numbers={numbers}
          chosen={chosen}
          onDone={(next) => {
            onChange(next);
            setIsOpen(false);
          }}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}

function NumbersChoice({ app, numbers, chosen, onDone, onClose }: {
  app: string;
  numbers: PhoneNumberSummary[];
  chosen: NumbersChosen;
  onDone: (chosen: NumbersChosen) => void;
  onClose: () => void;
}) {
  const t = useT();
  const boxes = useId();
  const [isEvery, setIsEvery] = useState(chosen.all_numbers);
  const [picked, setPicked] = useState<readonly string[]>(chosen.number_ids);
  const [isMissing, setIsMissing] = useState(false);

  function done() {
    if (isEvery) onDone({ all_numbers: true, number_ids: [] });
    else if (picked.length === 0) setIsMissing(true);
    // In the order the numbers are listed, whatever order they were ticked in.
    else onDone({ all_numbers: false, number_ids: numbers.filter(({ id }) => picked.includes(id)).map(({ id }) => id) });
  }

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("connect.numbersTitle", { app })}</DialogTitle>
        </DialogHeader>
        <ChoiceCards
          ariaLabel={t("connect.numbers")}
          value={isEvery ? "every" : "picked"}
          options={[
            { value: "every", label: t("connect.numbersEvery"), description: t("connect.numbersEveryDetail") },
            { value: "picked", label: t("connect.numbersPicked") },
          ]}
          onChange={(value) => {
            setIsEvery(value === "every");
            setIsMissing(false);
          }}
        />
        {!isEvery && (
          <ul className="grid gap-1 pl-8">
            {numbers.map((number) => {
              const box = `${boxes}-${number.id}`;
              return (
                <li key={number.id} className="flex min-h-11 items-center gap-3">
                  <Checkbox
                    id={box}
                    checked={picked.includes(number.id)}
                    onCheckedChange={(isTicked) => {
                      setPicked((ids) => (isTicked === true ? [...ids, number.id] : ids.filter((id) => id !== number.id)));
                      setIsMissing(false);
                    }}
                  />
                  <label htmlFor={box} className="flex-1 text-sm tabular-nums">
                    {shownAs(number)}
                    {number.label ? <span className="ml-2 text-muted-foreground">{number.label}</span> : null}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {isMissing && (
          <p role="alert" className="text-sm text-destructive">
            {t("connect.numbersPickOne")}
          </p>
        )}
        <DialogFooter>
          <Button onClick={done}>{t("connect.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
