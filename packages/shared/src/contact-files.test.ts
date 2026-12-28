import { describe, expect, it } from "vitest";

import { contactFileDelimiter, contactFileText, vcardLines } from "./contact-files";
import { detectContactColumns } from "./contact-import-headers";
import cases from "../vectors/contact-files.json";

const read = (file: string) =>
  contactFileText(Uint8Array.from(atob(file), (char) => char.charCodeAt(0)));

describe("the text of a contacts file", () => {
  it.each(cases.csv)("$name", ({ file, delimiter }) => {
    expect(contactFileDelimiter(read(file))).toBe(delimiter);
  });

  it("reads every Windows letter, and one that takes up a whole block", () => {
    expect(contactFileText(Uint8Array.of(0x80, 0x85, 0x99, 0x9F, 0xA0, 0xFF))).toBe("€…™Ÿ\u00A0ÿ");
    const long = new Uint8Array(20_000).fill(0xE9);
    expect(contactFileText(long)).toBe("é".repeat(20_000));
  });

  it("still shows the zeros of a UTF-16 file, which the import refuses", () => {
    expect(contactFileText(Uint8Array.of(0xFF, 0xFE, 0x50, 0, 0x68, 0))).toContain("\0");
  });
});

describe("the lines of a vCard", () => {
  it("says where a joined line starts, and where one swallowed the next person", () => {
    expect(
      vcardLines("END:VCARD\r\n BEGIN:VCARD\r\nN;QUOTED-PRINTABLE:a=\r\n b=\r\nc\r\nTEL:1"),
    ).toEqual([
      { text: "END:VCARDBEGIN:VCARD", line: 1, swallowed: 2 },
      { text: "N;QUOTED-PRINTABLE:a bc", line: 3, swallowed: null },
      { text: "TEL:1", line: 6, swallowed: null },
    ]);
  });
});

describe("the address column", () => {
  it.each(cases.headings)("$name", ({ headings, address }) => {
    const found = detectContactColumns(headings).address;
    expect(found === undefined ? null : headings[found]).toBe(address);
  });
});
