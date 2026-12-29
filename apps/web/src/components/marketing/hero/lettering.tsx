import type { MarketingLocale } from "@/i18n/marketing/footer";

// The two halves share a baseline. Each gap is optical, including that
// before the period. The opening’s h1 supplies the accessible text.
const O =
  "M105 216C43 216 0 171 0 108S43 0 105 0S210 45 210 108S167 216 105 216ZM105 182C145 182 171 152 171 108S145 34 105 34S39 64 39 108S65 182 105 182Z";
const U = "M0 4H39V127C39 163 56 182 89 182S139 163 139 127V4H178V128Q178 216 89 216Q0 216 0 128Z";
const n =
  "M0 212V60H36V84Q51 56 85 56C121 56 140 79 140 115V212H103V124C103 100 93 88 73 88C51 88 37 105 37 129V212Z";
const e =
  "M78 216C31 216 0 184 0 136C0 90 32 56 77 56C124 56 153 88 153 136V147H37C40 173 55 186 79 186C98 186 110 179 116 165H151C142 196 117 216 78 216ZM38 121H116C114 99 99 86 77 86C57 86 42 99 38 121Z";
const l = "M0 4H37V168Q37 183 52 183H61V213Q51 214 42 214C14 214 0 199 0 174Z";
const g =
  "M119 60H155V199Q155 271 78 271Q13 271 4 220H42Q47 241 79 241Q118 241 118 201V182Q102 205 70 205C28 205 0 174 0 131S29 56 70 56Q102 56 119 82ZM78 87C53 87 38 106 38 131S53 174 78 174S119 155 119 131S103 87 78 87Z";

export function Lettering({ locale }: { locale: MarketingLocale }) {
  const fr = locale === "fr-CA";
  const dx = fr ? 168 : 0;
  return (
    <>
      <span aria-hidden="true">
        <svg
          viewBox={fr ? "0 0 498 216" : "0 0 524 216"}
          fill="currentColor"
          fillRule="evenodd"
          focusable="false"
        >
          <path d={fr ? U : O} />
          <path transform={fr ? "translate(195)" : "translate(221)"} d={n} />
          <path transform={fr ? "translate(345)" : "translate(371)"} d={e} />
        </svg>
      </span>
      <span aria-hidden="true">
        <svg
          viewBox={`0 0 ${486 + dx} 216`}
          fill="currentColor"
          fillRule="evenodd"
          focusable="false"
          overflow="visible"
        >
          <path d={l} />
          <rect x="76" y="60" width="37" height="152" />
          <circle cx="94.5" cy="23" r="21" />
          {fr && <path transform="translate(125)" d={g} />}
          <path transform={`translate(${130 + dx})`} d={n} />
          <path transform={`translate(${280 + dx})`} d={e} />
          <circle cx={463 + dx} cy="192" r="23" />
        </svg>
      </span>
    </>
  );
}
