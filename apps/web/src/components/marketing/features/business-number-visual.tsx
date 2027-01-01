import { CountryText } from "@/components/marketing/country";
import { businessNumberCopy } from "@/i18n/marketing/business-number";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const US_NUMBERS = ["(512) 555-0119", "(512) 555-0134", "(512) 555-0162", "(512) 555-0188"];

// A local illustration of the number picker. Use the fictional 555-01xx
// range. Canada offers an area at this step, never a specific number.
export function BusinessNumberVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = businessNumberCopy(locale);
  return (
    <div className="bg-app-paper p-4 text-base text-app-ink sm:p-6">
      <CountryText
        us={
          <fieldset className="min-w-0">
            <legend className="mb-3 font-semibold">{copy.pickerLabel}</legend>
            <div className="divide-y divide-app-line overflow-hidden rounded-app-card border border-app-line">
              {US_NUMBERS.map((number, index) => (
                <label
                  key={number}
                  className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-3 font-medium tabular-nums hover:bg-app-inset has-checked:bg-app-tint has-checked:font-semibold"
                >
                  <input
                    className="size-5 shrink-0 cursor-pointer accent-current focus-visible:outline-2 focus-visible:outline-offset-2"
                    type="radio"
                    name="sample-number"
                    value={number}
                    defaultChecked={index === 0}
                  />
                  {number}
                </label>
              ))}
            </div>
          </fieldset>
        }
        ca={
          <>
            <p className="mb-3 font-semibold">{copy.pickerArea}</p>
            <p className="rounded-app-card bg-app-tint p-4 font-medium">{copy.pickerMasked}</p>
          </>
        }
      />
    </div>
  );
}
