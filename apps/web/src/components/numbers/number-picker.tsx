"use client";

import { NANP_AREA_CODES } from "@loonext/shared";
import { areaCodeHint, searchAreaCodes } from "@loonext/shared/area-codes";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { choiceSurface, SelectDot } from "@/components/ui/select-dot";
import { useT } from "@/i18n/provider";
import { useAvailableNumbers } from "@/lib/api/numbers";
import { formatPhone } from "@/lib/format/phone";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { cn } from "@/lib/utils";

type Country = "US" | "CA";

const DIGITS_SETTLE_MS = 400;
const MIN_SEARCH_DIGITS = 2;
const NUMBERS_AT_FIRST = 5;

const quietAction = "px-0 font-normal text-muted-foreground underline hover:text-foreground";

/**
 * A NumberPicker pick is either a full E.164 (order that exact number) or a
 * 3-digit area code (masked/CA — assign a number in it). Callers use this to
 * build the right create/remediate payload.
 */
export function isFullNumber(value: string): boolean {
  return /^\+1\d{10}$/.test(value);
}

/** The area code of a pick, whichever of its two forms it takes. */
export function pickedAreaCode(value: string): string {
  return isFullNumber(value) ? value.slice(2, 5) : value;
}

/** Orders the search and the first list only. The area code decides the country. */
function likelyCountry(): Country {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return Object.values(NANP_AREA_CODES).some(
    (entry) => entry.country === "CA" && entry.timezone === timeZone,
  )
    ? "CA"
    : "US";
}

/**
 * Shared choose-your-number picker. The area code and the digits narrow the
 * list, and neither is required (#86). `onSelect` receives one of:
 *  - a full E.164, to order that exact number;
 *  - a 3-digit area code, where the carrier hides the digits until the order
 *    (Canada reads "+14375------"), to be assigned a number in it;
 *  - null, when the search no longer covers the last pick.
 *
 * Once an area code is given, its first number is picked. Nothing is picked
 * before that, because nothing says where the business is.
 */
export function NumberPicker({
  country,
  initialAreaCode = null,
  selected,
  onSelect,
  onUseOwn,
}: {
  /** Fixed once the workspace has a number. Omit it to search both countries. */
  country?: Country;
  initialAreaCode?: string | null;
  selected: string | null;
  onSelect: (value: string | null) => void;
  /** Signing up only: bring the number they already have. */
  onUseOwn?: () => void;
}) {
  const t = useT();
  const likely = useMemo(() => likelyCountry(), []);
  const [query, setQuery] = useState(initialAreaCode ?? "");
  /** The digits field, and with it every number found. */
  const [showsDigits, setShowsDigits] = useState(false);
  const [digits, setDigits] = useState("");
  const digitsField = useRef<HTMLInputElement>(null);
  const settledDigits = useDebouncedValue(digits, DIGITS_SETTLE_MS);

  const typed = query.trim();
  const area = areaCodeHint(typed, country ?? null, t.locale);
  const areaCode = area?.code ?? null;
  const places = useMemo(
    () =>
      areaCode === null
        ? searchAreaCodes(typed, country ?? null, t.locale, { first: likely })
        : [],
    [areaCode, typed, country, t.locale, likely],
  );

  const search = {
    country: area?.country ?? country ?? likely,
    areaCode,
    contains:
      settledDigits.length >= MIN_SEARCH_DIGITS ? settledDigits : undefined,
  };
  const exact = useAvailableNumbers(
    { ...search, bestEffort: false },
    // Canadian digits are hidden, so there is nothing to browse without a code.
    { enabled: areaCode !== null || search.country === "US" },
  );
  const noneExact = exact.data?.masked === false && exact.data.data.length === 0;
  const nearby = useAvailableNumbers(
    { ...search, bestEffort: true },
    { enabled: noneExact && areaCode !== null },
  );
  const list = noneExact && areaCode !== null ? nearby : exact;

  const masked = list.data?.masked === true;
  const found = masked ? [] : (list.data?.data ?? []);
  const shown = showsDigits ? found : found.slice(0, NUMBERS_AT_FIRST);
  const pickIsListed = shown.some((n) => n.phone_number === selected);
  const pickAbove = selected !== null && isFullNumber(selected) && !pickIsListed;
  const firstPick = masked ? areaCode : (found[0]?.phone_number ?? null);

  useEffect(() => {
    if (selected === null && areaCode !== null && firstPick !== null) {
      onSelect(firstPick);
    }
  }, [selected, areaCode, firstPick, onSelect]);

  useEffect(() => {
    if (showsDigits) digitsField.current?.focus();
  }, [showsDigits]);

  function searchFor(next: string) {
    setQuery(next);
    if (selected !== null && pickedAreaCode(selected) !== next.trim()) {
      onSelect(null);
    }
  }

  function renderRow(phoneNumber: string, region: string | null) {
    const on = selected === phoneNumber;
    return (
      <div
        key={phoneNumber}
        className={cn(
          "flex items-center transition-colors",
          on ? "bg-accent/40 pr-3" : "hover:bg-accent/20",
        )}
      >
        <button
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => onSelect(phoneNumber)}
          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <SelectDot on={on} />
          <span
            className={cn(
              "flex-1 text-base tabular-nums",
              on ? "font-semibold text-primary" : "font-medium",
            )}
          >
            {formatPhone(phoneNumber)}
          </span>
          {region ? (
            <span className="shrink-0 text-[13px] text-muted-foreground">{region}</span>
          ) : null}
        </button>
        {/* Only on the chosen one, so the list has no button on every row. */}
        {on ? <CopyablePhoneNumber number={phoneNumber} iconOnly /> : null}
      </div>
    );
  }

  function renderNumbers() {
    if (list.isError) {
      return (
        <LoadError
          variant="inline"
          message={t("misc.numbersLoadFailed")}
          onRetry={() => void list.refetch()}
        />
      );
    }
    if (list.isLoading) {
      return (
        <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t("misc.numbersFinding")}
        </p>
      );
    }
    if (masked && areaCode !== null) {
      return (
        <div
          role="status"
          className={cn("flex items-start gap-3 rounded-md border px-3 py-2.5", choiceSurface(true))}
        >
          <SelectDot on />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">
              {t(noneExact ? "misc.numbersGetNearAreaCode" : "misc.numbersGetInAreaCode", {
                code: areaCode,
              })}
            </p>
            {noneExact ? null : (
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {t("misc.numbersMaskedInAreaCode", { code: areaCode })}
              </p>
            )}
          </div>
        </div>
      );
    }
    if (found.length === 0 && !pickAbove) {
      return list.data === undefined ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          {search.contains
            ? t("misc.numbersNoneWithDigits", { digits: search.contains })
            : t("misc.numbersNoneAtAll")}
        </p>
      );
    }
    return (
      <div className="space-y-2">
        {noneExact && areaCode !== null ? (
          <p role="status" className="text-[13px] text-muted-foreground">
            {t("misc.numbersNearby", { code: areaCode })}
          </p>
        ) : null}
        <div
          role="radiogroup"
          aria-label={t("misc.numbersAvailable")}
          className="max-h-64 divide-y divide-border overflow-auto rounded-lg border"
        >
          {pickAbove ? renderRow(selected, null) : null}
          {shown.map((n) =>
            // An exact area code already names the place above the list.
            renderRow(n.phone_number, areaCode === null || noneExact ? n.region : null),
          )}
        </div>
      </div>
    );
  }

  const browsing = areaCode !== null || typed === "";
  const canSearchDigits = browsing && !masked && !showsDigits && found.length > 0;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="np-area">{t("misc.areaCodeLabel")}</Label>
        <Input
          id="np-area"
          value={query}
          onChange={(event) => searchFor(event.target.value)}
          placeholder={
            search.country === "US"
              ? t("misc.areaCodeSearchUs")
              : t("misc.areaCodeSearchCa")
          }
          autoComplete="off"
          inputMode="search"
        />
        {area ? (
          <p role="status" className="text-[13px] text-muted-foreground">{area.label}</p>
        ) : null}
      </div>

      {browsing ? null : (places.length > 0 ? (
        <ul className="max-h-64 divide-y divide-border overflow-auto rounded-lg border">
          {places.map((place) => (
            <li key={place.code}>
              <button
                type="button"
                onClick={() => searchFor(place.code)}
                className="w-full px-3 py-3 text-left text-sm tabular-nums transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="text-[13px] text-muted-foreground">
          {t("misc.areaCodeNoMatch")}
        </p>
      ))}

      {browsing && !masked && showsDigits && (
        <div className="space-y-2">
          <Label htmlFor="np-digits">{t("misc.numbersByDigits")}</Label>
          <Input
            id="np-digits"
            ref={digitsField}
            value={digits}
            onChange={(event) =>
              setDigits(event.target.value.replaceAll(/\D/g, "").slice(0, 7))
            }
            inputMode="numeric"
            autoComplete="off"
          />
        </div>
      )}

      {browsing && renderNumbers()}

      <div className="flex flex-wrap gap-x-6 gap-y-1 empty:hidden">
        {onUseOwn && (
          <Button type="button" variant="link" className={quietAction} onClick={onUseOwn}>
            {t("misc.numbersUseOwn")}
          </Button>
        )}
        {canSearchDigits && (
          <Button
            type="button"
            variant="link"
            className={quietAction}
            onClick={() => setShowsDigits(true)}
          >
            {t("misc.numbersByDigits")}
          </Button>
        )}
      </div>
    </div>
  );
}
