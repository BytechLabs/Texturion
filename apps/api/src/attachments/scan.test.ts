import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { deflateRawSync, deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { MAX_SCANNABLE_BYTES, scanAttachment } from "./scan";

/**
 * #317 — the fixtures here are REAL containers, byte for byte.
 *
 * A scanner tested against hand-waved stubs proves the stubs parse. The ZIPs
 * below carry a genuine central directory that any unzip would read, and the
 * PDFs carry the actual dictionary keys a malicious PDF uses, so a change that
 * breaks the parser fails here instead of in an inbox.
 */

const enc = new TextEncoder();

/** Build a ZIP. An entry with `content` is really stored; the others only claim their sizes. */
function zip(
  entries: { name: string; compressed?: number; uncompressed?: number; content?: string | Uint8Array }[],
  options: { corruptDirectory?: boolean } = {},
): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const content = Buffer.from(entry.content ?? "");
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4B_50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(options.corruptDirectory ? 0x01_02_03_04 : 0x02_01_4B_50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(entry.compressed ?? data.length, 20);
    central.writeUInt32LE(entry.uncompressed ?? content.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    parts.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4B_50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}

const contentTypes = (...types: string[]) =>
  `<?xml version="1.0"?><Types>${types.map((type) => `<Override PartName="/p" ContentType="${type}"/>`).join("")}</Types>`;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A plausible, harmless spreadsheet. */
const honestSheet = () =>
  zip([
    { name: "[Content_Types].xml", content: contentTypes(`${XLSX}.main+xml`) },
    { name: "_rels/.rels", content: `<Relationships><Relationship Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", compressed: 300, uncompressed: 2400 },
    { name: "xl/worksheets/sheet1.xml", compressed: 900, uncompressed: 9000 },
  ]);

/** A PDF body wrapped in the header/trailer a reader expects. */
function pdf(body: string): Uint8Array {
  return enc.encode(`%PDF-1.7\n${body}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
}

describe("#317 scanAttachment — ZIP containers", () => {
  it("passes an ordinary spreadsheet", () => {
    expect(scanAttachment(honestSheet(), XLSX).verdict).toBe("clean");
  });

  it("blocks a macro project, whatever the document claims to be", () => {
    // The named attack: a spreadsheet whose real payload is VBA.
    const result = scanAttachment(
      zip([{ name: "xl/vbaProject.bin" }, { name: "xl/workbook.xml" }]),
      XLSX,
    );
    expect(result.verdict).toBe("blocked");
    expect(result.reason).toBe("zip_macro");
    // The message has to be usable by somebody between jobs, and must not
    // accuse a customer who may have been forwarded the file themselves.
    expect(result.message).toContain("macros");
    expect(result.message).not.toMatch(/virus|infected|attack/i);
  });

  it("blocks ODF's macro directory too, not just OpenXML's", () => {
    const result = scanAttachment(
      zip([{ name: "Basic/Standard/Module1.xml" }, { name: "content.xml" }]),
      "application/vnd.oasis.opendocument.text",
    );
    expect(result.reason).toBe("zip_macro");
  });

  it("blocks a macro part whatever its file is called", () => {
    const vba = "application/vnd.ms-office.vbaProject";
    for (const listing of [
      { name: "[Content_Types].xml", content: contentTypes(vba) },
      { name: "[content_types].xml", content: contentTypes(vba.replace("v", "&#x76;").replace("b", "&#98;")) },
      { name: "[Content_Types].xml", content: Buffer.from(contentTypes(vba), "utf16le") },
      { name: "[Content_Types].xml", content: contentTypes("application/vnd.ms-excel.sheet.macroEnabled.main+xml") },
      { name: "xl/_rels/workbook.xml.rels", content: `<Relationship Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="printer.bin"/>` },
    ]) {
      const result = scanAttachment(zip([listing, { name: "xl/printer.bin" }]), XLSX);
      expect(result.reason, listing.name).toBe("zip_macro");
    }
  });

  it("HOLDS a document whose list of parts cannot be read", () => {
    const file = zip([{ name: "[Content_Types].xml", content: contentTypes(XLSX) }]);
    file.fill(0xFF, 30 + "[Content_Types].xml".length, 60 + "[Content_Types].xml".length);
    expect(scanAttachment(file, XLSX).reason).toBe("zip_unreadable");
  });

  it("blocks an executable packed inside a document", () => {
    for (const name of [
      "payload.exe",
      "word/embeddings/setup.msi",
      "docProps/thumbs.scr",
      "x/run.ps1",
      "x/thing.lnk",
    ]) {
      const result = scanAttachment(zip([{ name }, { name: "content.xml" }]), DOCX);
      expect(result.verdict, name).toBe("blocked");
      expect(result.reason, name).toBe("zip_executable");
    }
  });

  it("blocks zip-slip, including the backslash spelling", () => {
    for (const name of ["../../etc/passwd", String.raw`..\..\windows\system32\x.xml`, "/abs.xml"]) {
      const result = scanAttachment(zip([{ name }]), DOCX);
      expect(result.verdict, name).toBe("blocked");
      expect(result.reason, name).toBe("zip_path_escape");
    }
  });

  it("blocks a decompression bomb but not ordinary XML compression", () => {
    // XML compresses hard — around 10:1 is normal and must not trip.
    const ordinary = scanAttachment(
      zip([{ name: "xl/sheet.xml", compressed: 1000, uncompressed: 12_000 }]),
      XLSX,
    );
    expect(ordinary.verdict).toBe("clean");

    const bomb = scanAttachment(
      zip([{ name: "xl/sheet.xml", compressed: 1000, uncompressed: 900_000 }]),
      XLSX,
    );
    expect(bomb.verdict).toBe("blocked");
    expect(bomb.reason).toBe("zip_expansion");
  });

  it("HOLDS a document whose insides cannot be read, rather than passing it", () => {
    // "We could not check it" must never resolve to "so we delivered it".
    const result = scanAttachment(zip([{ name: "a.xml" }], { corruptDirectory: true }), XLSX);
    expect(result.verdict).toBe("unscannable");
    expect(result.reason).toBe("zip_unreadable");
    expect(result.message).toContain("holding it");
  });

  it("HOLDS a declared document that is not a ZIP at all", () => {
    const result = scanAttachment(enc.encode("just some text, not a container"), DOCX);
    expect(result.verdict).toBe("unscannable");
  });
});

describe("#317 scanAttachment — PDF", () => {
  it("passes an ordinary invoice", () => {
    const result = scanAttachment(
      pdf("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj"),
      "application/pdf",
    );
    expect(result.verdict).toBe("clean");
  });

  it("blocks /Launch, which starts another program", () => {
    const result = scanAttachment(
      pdf("1 0 obj << /A << /S /Launch /F (cmd.exe) >> >> endobj"),
      "application/pdf",
    );
    expect(result.verdict).toBe("blocked");
    expect(result.reason).toBe("pdf_launch");
  });

  it("blocks JavaScript that runs on open", () => {
    const result = scanAttachment(
      pdf(String.raw`1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert\(1\)) >> >> endobj`),
      "application/pdf",
    );
    expect(result.verdict).toBe("blocked");
    expect(result.reason).toBe("pdf_auto_javascript");
  });

  it("ALLOWS form-validation JavaScript with no auto-run", () => {
    // The deliberate false-positive concession. Fillable PDFs in the trades
    // carry field-validation scripts; blocking those would make this guard
    // something people route around, and routed-around guards protect nobody.
    const result = scanAttachment(
      pdf("1 0 obj << /AcroForm << /Fields [ << /JS (validate()) >> ] >> >> endobj"),
      "application/pdf",
    );
    expect(result.verdict).toBe("clean");
  });

  it("blocks a PDF carrying an embedded program", () => {
    const result = scanAttachment(
      pdf("1 0 obj << /Type /EmbeddedFile >> endobj\n2 0 obj << /F (invoice-1481.exe) >> endobj"),
      "application/pdf",
    );
    expect(result.verdict).toBe("blocked");
    expect(result.reason).toBe("pdf_embedded_executable");
  });

  it("allows a PDF with an embedded ordinary file", () => {
    const result = scanAttachment(
      pdf("1 0 obj << /Type /EmbeddedFile >> endobj\n2 0 obj << /F (receipt.png) >> endobj"),
      "application/pdf",
    );
    expect(result.verdict).toBe("clean");
  });
});

/** A PDF that keeps `objects` in a compressed object stream, as most PDFs do. */
function packedPdf(
  objects: string[],
  { dictionary = "/Type /ObjStm /Filter /FlateDecode", outside = "", pack = true } = {},
): Uint8Array {
  let offset = 0;
  const header = objects.map((object, index) => {
    const pair = `${index + 10} ${offset}`;
    offset += object.length + 1;
    return pair;
  }).join(" ");
  const content = Buffer.from(`${header}\n${objects.join("\n")}`, "latin1");
  return new Uint8Array(Buffer.concat([
    Buffer.from(`%PDF-1.7\n${outside}\n5 0 obj << ${dictionary} /N ${objects.length} /First ${header.length + 1} >>\nstream\r\n`),
    pack ? deflateSync(content) : content,
    Buffer.from("\nendstream\nendobj\n%%EOF\n"),
  ]));
}

const scanPdf = (bytes: Uint8Array) => scanAttachment(bytes, "application/pdf");

describe("PDF names and object streams", () => {
  it("reads a name however it is spelled", () => {
    expect(scanPdf(pdf("1 0 obj << /A << /S /L#61unch >> >> endobj")).reason).toBe("pdf_launch");
    expect(
      scanPdf(pdf("1 0 obj << /Open#41ction << /S /Java#53cript /#4a#53 (x) >> >> endobj")).reason,
    ).toBe("pdf_auto_javascript");
  });

  it("reads the objects inside an object stream", () => {
    expect(scanPdf(packedPdf(["<< /Type /Catalog /Pages 11 0 R >>", "<< /Type /Pages /Kids [] >>"])).verdict).toBe("clean");
    expect(scanPdf(packedPdf(["<< /S /Launch /F (cmd) >>"])).reason).toBe("pdf_launch");
    expect(scanPdf(packedPdf(["<< /S /Launch >>"], { dictionary: "/Type /Obj#53tm", pack: false })).reason).toBe("pdf_launch");
    // The action is in one object and what starts it is in another.
    expect(
      scanPdf(packedPdf(["<< /Type /Catalog /OpenAction 11 0 R >>", "<< /S /JavaScript /JS (x) >>"])).reason,
    ).toBe("pdf_auto_javascript");
  });

  it("passes a fillable form whose fields format what is typed", () => {
    expect(
      scanPdf(packedPdf([
        "<< /Type /Catalog /OpenAction [12 0 R /Fit] /AcroForm << /Fields [11 0 R] >> >>",
        "<< /FT /Tx /T (Date) /AA << /K 13 0 R /F << /S /JavaScript /JS (AFDate_Format(1);) >> >> >>",
        "<< /Type /Page >>",
        "<< /S /JavaScript /JS (AFDate_Keystroke(1);) >>",
      ])).verdict,
    ).toBe("clean");
  });

  it("blocks a script that starts with a page, or follows another action", () => {
    expect(
      scanPdf(pdf("1 0 obj << /Type /Page /AA << /O 2 0 R >> >> endobj 2 0 obj << /S /JavaScript /JS (x) >> endobj")).reason,
    ).toBe("pdf_auto_javascript");
    expect(
      scanPdf(pdf("1 0 obj << /OpenAction << /S /GoTo /Next [2 0 R] >> >> endobj 2 0 obj << /S /JavaScript /JS (x) >> endobj")).reason,
    ).toBe("pdf_auto_javascript");
    // An object that cannot be read is judged by its names.
    expect(
      scanPdf(pdf("1 0 obj << /OpenAction [ /Fit > endobj 2 0 obj << /S /JavaScript /JS (x) >> endobj")).reason,
    ).toBe("pdf_auto_javascript");
  });

  it("reads an embedded file's name in every form", () => {
    for (const name of [String.raw`(setup\056exe)`, "<73657475702e657865>", "<FEFF00610062002E006500780065>", "(a(1).exe)"]) {
      expect(
        scanPdf(pdf(`1 0 obj << /Type /EmbeddedFile >> endobj 2 0 obj << /UF ${name} >> endobj`)).reason,
        name,
      ).toBe("pdf_embedded_executable");
    }
  });

  it("HOLDS an object stream it cannot unpack", () => {
    const objects = ["<< /Type /Catalog >>"];
    for (const options of [
      { pack: false },
      { dictionary: "/Type /ObjStm /Filter [/ASCIIHexDecode /FlateDecode]" },
      { dictionary: "/Type /ObjStm /Filter 9 0 R" },
    ]) {
      expect(scanPdf(packedPdf(objects, options)).reason, JSON.stringify(options)).toBe("pdf_unreadable");
    }
  });

  it("reads a locked PDF that opens without a password, and HOLDS one that asks for it", () => {
    const locked = (name: string) =>
      scanPdf(new Uint8Array(readFileSync(new URL(`fixtures/locked-${name}.pdf`, import.meta.url))));
    expect(locked("plain").verdict).toBe("clean");
    for (const cipher of ["rc4", "aes128", "aes256"]) {
      expect(locked(`${cipher}-script`).reason, cipher).toBe("pdf_auto_javascript");
    }
    expect(locked("with-password").verdict).toBe("unscannable");
    expect(locked("with-password").reason).toBe("pdf_locked");
  });

  it("HOLDS a locked PDF with a file inside, whose name it cannot read", () => {
    const lock = "9 0 obj << /Encrypt 8 0 R >> endobj";
    expect(scanPdf(pdf(lock)).verdict).toBe("clean");
    expect(scanPdf(pdf(`${lock} 1 0 obj << /Type /EmbeddedFile >> endobj`)).reason).toBe("pdf_locked");
  });

  it("stays quick on a large file full of half-written parts", () => {
    for (const piece of ["/F(", "1 0 obj <<", "9", ">>stream\n", "/AA ", "% ", "/ID [(", "/Encrypt 1 0 R 1 0 obj <<"]) {
      const started = Date.now();
      scanPdf(enc.encode(`%PDF-1.7\n/JS /AA /Encrypt ${piece.repeat(6_000_000 / piece.length)}`));
      expect(Date.now() - started, piece).toBeLessThan(10_000);
    }
  }, 90_000);
});

describe("#317 scanAttachment — the boundaries", () => {
  it("passes media, which carries no container to hide in", () => {
    // The byte-signature check at the boundary already proved these are what
    // they claim; there is nothing further to read.
    for (const type of ["image/jpeg", "image/png", "audio/mpeg", "video/mp4"]) {
      expect(scanAttachment(enc.encode("....binary...."), type).verdict, type).toBe("clean");
    }
  });

  it("HOLDS an empty file rather than calling it clean", () => {
    expect(scanAttachment(new Uint8Array(0), "application/pdf").verdict).toBe("unscannable");
  });

  it("HOLDS a file above the ceiling — the documented cost behaviour", () => {
    // #317 asks for a ceiling with a stated behaviour. "Too big to check" must
    // resolve to held, never to delivered: waving through exactly the files
    // nobody looked at would invert the whole point.
    const huge = new Uint8Array(MAX_SCANNABLE_BYTES + 1);
    huge.set(enc.encode("%PDF-1.7"), 0);
    const result = scanAttachment(huge, "application/pdf");
    expect(result.verdict).toBe("unscannable");
    expect(result.reason).toBe("too_large");
  });

  it("reads the type without being fooled by parameters or case", () => {
    const result = scanAttachment(
      pdf("<< /A << /S /Launch >> >>"),
      "APPLICATION/PDF; charset=binary",
    );
    expect(result.reason).toBe("pdf_launch");
  });

  it("never returns a blocked verdict without telling the person why", () => {
    // A held file with no explanation is the silent drop #317 calls out by
    // name as its own failure.
    const results = [
      scanAttachment(zip([{ name: "xl/vbaProject.bin" }]), XLSX),
      scanAttachment(pdf("/Launch"), "application/pdf"),
      scanAttachment(new Uint8Array(0), "application/pdf"),
    ];
    for (const result of results) {
      expect(result.verdict).not.toBe("clean");
      expect(Boolean(result.reason), JSON.stringify(result)).toBe(true);
      expect(result.message!.length).toBeGreaterThan(30);
    }
  });
});
