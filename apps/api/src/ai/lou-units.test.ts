import { describe, expect, it } from "vitest";

import { LOU_UNITS_KNOWN, louConvert } from "./lou-units";

describe("a unit conversion, worked out by the server", () => {
  it("names both units in full and says about when the figure was rounded", () => {
    expect(louConvert("5 gallons to litres")).toEqual({ amount: 5, text: "5 US gallons is about 18.93 litres" });
    expect(louConvert("1 gallon to litres")?.text).toBe("1 US gallon is about 3.785 litres");
    expect(louConvert("12 inches to feet")?.text).toBe("12 inches is 1 foot");
    expect(louConvert("2 km to m")?.text).toBe("2 kilometres is 2,000 metres");
    expect(louConvert("1 imperial gallon to litres")?.text).toBe("1 imperial gallon is about 4.546 litres");
    expect(louConvert("1200 sq ft to m2")?.text).toBe("1,200 square feet is about 111.48 square metres");
    expect(louConvert("60000 BTU/h to kW")?.text).toBe("60,000 BTU per hour is about 17.58 kilowatts");
    expect(louConvert("3 tons of cooling to btu/h")?.text).toBe("3 tons of refrigeration is 36,000 BTU per hour");
    // Written with its full stops, a unit is the same unit.
    expect(louConvert("0.5 in. w.c. to Pa")?.text).toBe("0.5 inches of water is about 124.54 pascals");
    expect(louConvert("0.5 in wc to pa")?.text).toBe("0.5 inches of water is about 124.54 pascals");
    expect(louConvert("30 psi to kPa")?.text).toBe("30 psi is about 206.84 kilopascals");
    expect(louConvert("10 lb to kg")?.text).toBe("10 pounds is about 4.536 kilograms");
    expect(louConvert("100000 btu/h to watts")?.text).toBe("100,000 BTU per hour is about 29,307 watts");
    // A comma parts thousands in English: a thousand gallons is not one gallon.
    expect(louConvert("1,000 gallons to litres")).toEqual({ amount: 1000, text: "1,000 US gallons is about 3,785 litres" });
    expect(louConvert("1,250.5 gallons to litres")?.amount).toBe(1250.5);
  });

  it("converts a temperature by its own rule", () => {
    expect(louConvert("72 F to C")?.text).toBe("72 degrees Fahrenheit is about 22.22 degrees Celsius");
    expect(louConvert("-40 °F to °C")).toEqual({ amount: -40, text: "-40 degrees Fahrenheit is -40 degrees Celsius" });
    expect(louConvert("100 celsius to fahrenheit")?.text).toBe("100 degrees Celsius is 212 degrees Fahrenheit");
    expect(louConvert("0 C to K")?.text).toBe("0 degrees Celsius is 273.15 kelvin");
    expect(louConvert("300 K to C")?.text).toBe("300 kelvin is 26.85 degrees Celsius");
  });

  it("answers in French with a comma for the decimals", () => {
    expect(louConvert("5 gallons en litres", "fr")?.text).toBe("5 gallons américains font environ 18,93 litres");
    // A comma before three digits could part thousands or decimals there, so nothing is guessed.
    expect(louConvert("1,000 gallons en litres", "fr")).toBeNull();
    expect(louConvert("1.000 gallons en litres", "fr")).toBeNull();
    expect(louConvert("1.5 gallons en litres", "fr")?.text).toBe("1,5 gallon américain font environ 5,678 litres".replace("gallon américain", "gallons américains"));
    expect(louConvert("3,5 pieds en mètres", "fr")?.text).toBe("3,5 pieds font environ 1,067 mètres");
    expect(louConvert("12 pouces en pieds", "fr")?.text).toBe("12 pouces font 1 pied");
  });

  it("guesses nothing: an unknown unit, two kinds, or no amount is no conversion", () => {
    for (const asked of ["5 gallons to dollars", "5 gallons to metres", "five gallons to litres", "gallons to litres", "5 gallons", "5 widgets to litres", "5 to litres", "", "1e3 m to km", "5 gallons to litres to feet", "1,5 gallons to litres", "1,00 gallons to litres", "1,0000 gallons to litres", ",5 gallons to litres"]) {
      expect(louConvert(asked), asked).toBeNull();
    }
    // What it knows is told to the model in one line.
    expect(LOU_UNITS_KNOWN).toContain("US gallons");
    expect(LOU_UNITS_KNOWN).toContain("degrees Celsius");
  });
});
