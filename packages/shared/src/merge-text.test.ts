import { describe, expect, it } from "vitest";
import { mergeText } from "./merge-text";

const NOTES = "Side gate sticks\nDog in the yard\nKey under the mat";

describe(mergeText, () => {
  it("keeps what each of the two added", () => {
    expect(mergeText(NOTES, `${NOTES}\nPays by cheque`, `New boiler in May\n${NOTES}`)).toBe(
      `New boiler in May\n${NOTES}\nPays by cheque`,
    );
    expect(mergeText("", "Pays by cheque", "Dog in the yard")).toBe("Dog in the yard\nPays by cheque");
  });

  it("takes a change that only one of them made", () => {
    expect(mergeText(NOTES, NOTES.replace("mat", "pot"), NOTES.replace("Dog", "Two dogs"))).toBe(
      "Side gate sticks\nTwo dogs in the yard\nKey under the pot",
    );
    expect(mergeText(NOTES, NOTES.replace("Dog in the yard\n", ""), `${NOTES}\nPays by cheque`)).toBe(
      "Side gate sticks\nKey under the mat\nPays by cheque",
    );
  });

  it("keeps both when they changed the same line", () => {
    expect(mergeText("Gate code 1234", "Gate code 1234, ring first", "Gate code 5678")).toBe(
      "Gate code 5678\nGate code 1234, ring first",
    );
  });

  it("keeps the longer of two lines when it says all of the other", () => {
    expect(mergeText("", "Dog in the yard, ring first", "Dog in the yard")).toBe("Dog in the yard, ring first");
    expect(mergeText("", "Dog in the yard", "Dog in the yard, ring first")).toBe("Dog in the yard, ring first");
  });

  it("keeps a line one of them changed and the other took out", () => {
    expect(mergeText(NOTES, "Side gate sticks\nKey under the mat", NOTES.replace("Dog", "Two dogs"))).toBe(
      "Side gate sticks\nTwo dogs in the yard\nKey under the mat",
    );
  });

  it("gives the same answer when a save is sent again", () => {
    const mine = "Gate code 1234, ring first";
    const saved = mergeText("Gate code 1234", mine, "Gate code 5678");
    expect(mergeText("Gate code 1234", mine, saved)).toBe(saved);
  });

  it("changes nothing when nobody else did", () => {
    expect(mergeText(NOTES, "", NOTES)).toBe("");
    expect(mergeText(NOTES, NOTES, "Dog in the yard")).toBe("Dog in the yard");
    expect(mergeText("a  \n", "a  \nb", "a  \n")).toBe("a  \nb");
  });
});
