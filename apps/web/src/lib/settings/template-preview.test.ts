import { describe, expect, it } from "vitest";

import { previewTemplate, SAMPLE_FIRST_NAME } from "./template-preview";

describe(previewTemplate, () => {
  it("resolves {first_name} (sample) and {business_name}", () => {
    expect(
      previewTemplate("Hi {first_name}, thanks for texting {business_name}.", "Ace HVAC", null),
    ).toBe(`Hi ${SAMPLE_FIRST_NAME}, thanks for texting Ace HVAC.`);
  });

  it("degrades an empty message to empty", () => {
    expect(previewTemplate("", "Ace", null)).toBe("");
  });
});
