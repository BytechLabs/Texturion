/**
 * Unit conversions, worked out by the server from a fixed table (D267).
 *
 * Lou's own knowledge is not shown, because nothing here could check it: "a US gallon is 3.9
 * litres" reads as well as the right figure. A conversion is the one piece of it a small table
 * settles for good, so the model names an amount and two units, `[[convert 5 gallons to
 * litres]]`, and the factor, the arithmetic and the words are all the server's. The answer
 * names both units in full, so a unit the model picked wrongly is there for the person to see.
 */

type Kind = "length" | "area" | "volume" | "mass" | "power" | "energy" | "pressure" | "temperature";

interface Unit {
  readonly kind: Kind;
  /** How many of the kind's base unit one of these is. Unused for temperature. */
  readonly base: number;
  /** Singular and plural, as the answer writes them. */
  readonly en: readonly [string, string];
  readonly fr: readonly [string, string];
  /** Other ways people write it. */
  readonly also: string;
}

const unit = (kind: Kind, base: number, en: readonly [string, string], fr: readonly [string, string], also = ""): Unit => ({ kind, base, en, fr, also });

/** Every factor is the unit's definition, not a rounded figure. */
const UNITS: readonly Unit[] = [
  unit("length", 0.001, ["millimetre", "millimetres"], ["millimètre", "millimètres"], "mm|millimeter|millimeters"),
  unit("length", 0.01, ["centimetre", "centimetres"], ["centimètre", "centimètres"], "cm|centimeter|centimeters"),
  unit("length", 1, ["metre", "metres"], ["mètre", "mètres"], "m|meter|meters"),
  unit("length", 1000, ["kilometre", "kilometres"], ["kilomètre", "kilomètres"], "km|kilometer|kilometers"),
  unit("length", 0.0254, ["inch", "inches"], ["pouce", "pouces"], "in|po"),
  unit("length", 0.3048, ["foot", "feet"], ["pied", "pieds"], "ft|pi"),
  unit("length", 0.9144, ["yard", "yards"], ["verge", "verges"], "yd"),
  unit("length", 1609.344, ["mile", "miles"], ["mille", "milles"], "mi"),
  unit("area", 0.09290304, ["square foot", "square feet"], ["pied carré", "pieds carrés"], "sq ft|sqft|ft2|ft²|pi2|pi²"),
  unit("area", 1, ["square metre", "square metres"], ["mètre carré", "mètres carrés"], "sq m|m2|m²|square meter|square meters"),
  unit("volume", 0.001, ["millilitre", "millilitres"], ["millilitre", "millilitres"], "ml|milliliter|milliliters"),
  unit("volume", 1, ["litre", "litres"], ["litre", "litres"], "l|liter|liters"),
  // A gallon with nothing before it is the US one, and the answer says so.
  unit("volume", 3.785411784, ["US gallon", "US gallons"], ["gallon américain", "gallons américains"], "gallon|gallons|gal|us gal"),
  unit("volume", 4.54609, ["imperial gallon", "imperial gallons"], ["gallon impérial", "gallons impériaux"], "imp gal|uk gallon|uk gallons"),
  unit("volume", 28.316846592, ["cubic foot", "cubic feet"], ["pied cube", "pieds cubes"], "cu ft|ft3|ft³|pi3|pi³"),
  unit("volume", 1000, ["cubic metre", "cubic metres"], ["mètre cube", "mètres cubes"], "m3|m³|cubic meter|cubic meters"),
  unit("mass", 0.001, ["gram", "grams"], ["gramme", "grammes"], "g"),
  unit("mass", 1, ["kilogram", "kilograms"], ["kilogramme", "kilogrammes"], "kg|kilo|kilos"),
  unit("mass", 0.45359237, ["pound", "pounds"], ["livre", "livres"], "lb|lbs"),
  unit("mass", 0.028349523125, ["ounce", "ounces"], ["once", "onces"], "oz"),
  unit("power", 1, ["watt", "watts"], ["watt", "watts"], "w"),
  unit("power", 1000, ["kilowatt", "kilowatts"], ["kilowatt", "kilowatts"], "kw"),
  unit("power", 0.29307107, ["BTU per hour", "BTU per hour"], ["BTU par heure", "BTU par heure"], "btu/h|btuh|btu/hr|btu an hour|btus per hour|btu/heure"),
  unit("power", 3516.8528421, ["ton of refrigeration", "tons of refrigeration"], ["tonne de réfrigération", "tonnes de réfrigération"], "ton of cooling|tons of cooling|refrigeration ton|refrigeration tons"),
  // The mechanical one. The French cheval-vapeur (ch) is the metric one, another unit, so it is no name for this.
  unit("power", 745.69987158, ["horsepower", "horsepower"], ["HP", "HP"], "hp"),
  unit("energy", 1, ["joule", "joules"], ["joule", "joules"], "j"),
  unit("energy", 1055.05585262, ["BTU", "BTU"], ["BTU", "BTU"], "btus"),
  unit("energy", 3_600_000, ["kilowatt-hour", "kilowatt-hours"], ["kilowattheure", "kilowattheures"], "kwh|kilowatt hour|kilowatt hours"),
  unit("pressure", 1, ["pascal", "pascals"], ["pascal", "pascals"], "pa"),
  unit("pressure", 1000, ["kilopascal", "kilopascals"], ["kilopascal", "kilopascals"], "kpa"),
  unit("pressure", 100_000, ["bar", "bar"], ["bar", "bars"], "bars"),
  unit("pressure", 6894.757293168, ["psi", "psi"], ["psi", "psi"], "pound per square inch|pounds per square inch|lb/po2|lb/po²"),
  unit("pressure", 249.08891, ["inch of water", "inches of water"], ["pouce d'eau", "pouces d'eau"], "in wc|inwc|in w.c.|inch of water column|inches of water column"),
  unit("temperature", 0, ["degree Celsius", "degrees Celsius"], ["degré Celsius", "degrés Celsius"], "c|°c|celsius|centigrade"),
  unit("temperature", 0, ["degree Fahrenheit", "degrees Fahrenheit"], ["degré Fahrenheit", "degrés Fahrenheit"], "f|°f|fahrenheit"),
  unit("temperature", 0, ["kelvin", "kelvin"], ["kelvin", "kelvins"], "k|kelvins"),
];

/** A unit as written, one way: no capitals, no full stops, one space between words. */
function plain(written: string): string {
  return written.toLowerCase().normalize("NFC").replaceAll("’", "'").replaceAll(".", "").replaceAll(/\s+/gu, " ").trim();
}

const BY_NAME = new Map<string, Unit>();
for (const one of UNITS) {
  for (const name of [...one.en, ...one.fr, ...one.also.split("|")]) if (name !== "") BY_NAME.set(plain(name), one);
}

/** Celsius from a temperature in any of the three, and back. */
function toCelsius(value: number, from: Unit): number {
  if (from.en[0] === "degree Fahrenheit") return ((value - 32) * 5) / 9;
  return from.en[0] === "kelvin" ? value - 273.15 : value;
}
function fromCelsius(value: number, to: Unit): number {
  if (to.en[0] === "degree Fahrenheit") return (value * 9) / 5 + 32;
  return to.en[0] === "kelvin" ? value + 273.15 : value;
}

/**
 * An amount as it is written inside a reference. In English a comma parts thousands and a full
 * stop the decimals. In French a comma or a full stop parts the decimals, and one of them before exactly three
 * digits could be either, so it is no amount: "1,000" read as one would answer a question about a thousand.
 */
function amountOf(written: string, locale: "en" | "fr"): number | null {
  if (locale === "en") {
    if (/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(written)) return Number(written.replaceAll(",", ""));
    return /^-?\d+(?:\.\d+)?$/.test(written) ? Number(written) : null;
  }
  if (!/^-?\d+(?:[.,]\d+)?$/.test(written) || /[.,]\d{3}$/.test(written)) return null;
  return Number(written.replace(",", "."));
}

export interface LouConversion {
  /** The amount asked for, for checking that the person gave it. */
  readonly amount: number;
  /** "5 US gallons is about 18.93 litres", in the answer's language. It says about whenever the figure was rounded. */
  readonly text: string;
}

/** What `[[convert ...]]` holds after the word convert: an amount, a unit, "to", a unit. */
const CONVERT = /^(\S+)\s+(.+?)\s+(?:to|in|en|à)\s+(.+)$/iu;

/** The units of one kind, for telling the model what it can ask for. */
export const LOU_UNITS_KNOWN = UNITS.map((one) => one.en[1]).join(", ");

/**
 * One conversion, worked out here. Null when the amount is no number, a unit is not in the
 * table, or the two units measure different things: nothing is guessed.
 */
export function louConvert(asked: string, locale: "en" | "fr" = "en"): LouConversion | null {
  const [, written = "", fromName = "", toName = ""] = CONVERT.exec(asked.trim()) ?? [];
  const amount = amountOf(written, locale);
  if (amount === null) return null;
  const from = BY_NAME.get(plain(fromName));
  const to = BY_NAME.get(plain(toName));
  if (from === undefined || to === undefined || from.kind !== to.kind || !Number.isFinite(amount)) return null;
  const value = from.kind === "temperature" ? fromCelsius(toCelsius(amount, from), to) : (amount * from.base) / to.base;
  // Four figures that count, and never coarser than a hundredth below a thousand: a converted measure is not read closer than that.
  const size = Math.abs(value);
  const rounded = size >= 1000 ? Math.round(value) : Number(size >= 100 ? value.toFixed(2) : value.toPrecision(4));
  const shown = (figure: number): string => new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 6 }).format(figure);
  const named = (one: Unit, figure: number): string => one[locale][Math.abs(figure) === 1 ? 0 : 1];
  const exact = Math.abs(rounded - value) <= Math.abs(value) * 1e-9;
  const is = locale === "fr" ? (exact ? "font" : "font environ") : (exact ? "is" : "is about");
  return { amount, text: `${shown(amount)} ${named(from, amount)} ${is} ${shown(rounded)} ${named(to, rounded)}` };
}
