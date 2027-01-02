"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { makeTranslate } from "@/i18n/translate";
import { triggerBlobDownload } from "@/lib/api/contacts-export";
import type { CompanyView, PhoneNumberSummary } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { drawTextCode } from "@/lib/settings/text-code-picture";

/** D367: the QR code people scan to text one of this workspace's numbers. */
export function TextCodeCard({ company, numbers }: {
  company: CompanyView;
  /** The ones that work, oldest first. */
  numbers: PhoneNumberSummary[];
}) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const number = numbers.find(({ id }) => id === chosen)?.number_e164 ?? numbers[0]?.number_e164;
  if (!number) return null;

  return (
    <div id="text-code">
      <ItemRow title={t("settings.textCodeTitle")} onOpen={() => setIsOpen(true)} />
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("settings.textCodeTitle")}</DialogTitle>
            <DialogDescription>{t("settings.textCodeHint")}</DialogDescription>
          </DialogHeader>
          {numbers.length > 1 && (
            <SimpleSelect
              className="w-full"
              aria-label={t("settings.textCodeNumber")}
              value={chosen ?? numbers[0].id}
              onValueChange={setChosen}
              options={numbers.map(({ id, number_e164 }) => ({
                value: id,
                label: formatPhone(number_e164 ?? ""),
                copyValue: number_e164,
              }))}
            />
          )}
          <TextCode key={number} number={number} words={makeTranslate(company.locale)("settings.textCodeWords")} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The picture itself, so what is saved is what was seen. */
function TextCode({ number, words }: { number: string; words: string }) {
  const t = useT();
  const label = formatPhone(number);
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | "failed" | null>(null);
  useEffect(() => {
    let isCurrent = true;
    let url: string | null = null;
    void drawTextCode({ number, words, label }).then((blob) => {
      if (!isCurrent) return;
      url = blob && URL.createObjectURL(blob);
      setPicture(blob && url ? { blob, url } : "failed");
    });
    return () => {
      isCurrent = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [number, words, label]);

  if (picture === "failed") return <LoadError />;
  if (!picture) return <Skeleton className="aspect-[11/13] w-full" />;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn here, nothing to fetch */}
      <img
        src={picture.url}
        alt={t("settings.textCodeAlt", { number: label })}
        className="w-full rounded-app-card border border-app-line"
      />
      <Button onClick={() => triggerBlobDownload(picture.blob, `text-us-${number.slice(2)}.png`)}>
        {t("settings.textCodeSave")}
      </Button>
    </>
  );
}
