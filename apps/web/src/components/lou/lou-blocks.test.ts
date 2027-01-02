import { describe, expect, it } from "vitest";

import type { LouPart } from "@/lib/api/lou";

import { louBlocks } from "./lou-blocks";

const QUOTE = ["“", "”"] as const;

const lou = (text: string): LouPart => ({ kind: "lou", text });
const server = (text: string): LouPart => ({ kind: "server", text });
const record = (text: string, shape: "words" | "value" = "words", draft?: true): LouPart => ({
  kind: "record", text, shape, lookup: "L1", table: "tasks", column: "title", writtenBy: "crew", ...(draft ? { draft } : {}),
});

/** A block as one string, each piece marked with whose words it is. */
const read = (parts: LouPart[]) =>
  louBlocks(parts, QUOTE).map((block) => {
    const said = (pieces: { voice: string; text: string }[]) => pieces.map((piece) => `${piece.voice}[${piece.text}]`).join("");
    if (block.kind === "line") return said(block.pieces);
    if (block.kind === "rows") return block.rows.map((row) => `row: ${said(row)}`);
    return block.kind === "draft" ? `draft: ${block.text}` : "gap";
  });

describe("an answer laid out for the screen", () => {
  it("keeps every piece, in its order, as whose words it is", () => {
    expect(read([lou("The task "), record("Fix tap"), lou(" is due "), record("Mon, Jan 4", "value"), server(" (due)"), lou(".")])).toEqual([
      "lou[The task ]record[“Fix tap”]lou[ is due ]record[Mon, Jan 4]server[ (due)]lou[.]",
    ]);
  });

  it("puts a record's words in the answer's own quotation marks", () => {
    const blocks = louBlocks([record("Fix tap")], ["« ", " »"]);
    expect(blocks).toEqual([{ kind: "line", pieces: [{ voice: "record", text: "« Fix tap »" }] }]);
  });

  it("turns the server's list into rows under its heading", () => {
    expect(
      read([
        lou("These are open."),
        server("\nTasks that are open:"),
        server("\n- "), record("Fix tap"), server(", due "), record("Jan 4", "value"),
        server("\n- "), record("Paint fence"),
        server("\n"),
        lou("Two in all."),
      ]),
    ).toEqual([
      "lou[These are open.]",
      "server[Tasks that are open:]",
      ["row: record[“Fix tap”]server[, due ]record[Jan 4]", "row: record[“Paint fence”]"],
      "lou[Two in all.]",
    ]);
  });

  it("keeps the server's own last row of a list, and drops a row with nothing in it", () => {
    expect(read([server("\n- "), record("Fix tap"), server("\n- "), server("\n- 3 more not shown\n")])).toEqual([
      ["row: record[“Fix tap”]", "row: server[3 more not shown]"],
    ]);
  });

  it("does not make a row of a line Lou or a customer began with a dash", () => {
    expect(read([lou("- not a row\n"), record("- nor this")])).toEqual(["lou[- not a row]", "record[“- nor this”]"]);
  });

  it("keeps the closing lines apart from the answer, each on its own line", () => {
    expect(read([lou("One is urgent."), server("\n\nShown: 1 of 5 found (open tasks).\nNot shown: 2 found (calls today).")])).toEqual([
      "lou[One is urgent.]",
      "gap",
      "server[Shown: 1 of 5 found (open tasks).]",
      "server[Not shown: 2 found (calls today).]",
    ]);
  });

  it("makes one block of a draft, with a record's value in it as the customer will read it", () => {
    expect(
      read([
        lou("Here is a text.\n"),
        { kind: "draft", text: "Hi " },
        record("Jordan", "words", true),
        { kind: "draft", text: ", it is $180 installed.\nThanks!" },
        server("\nFilled in from a customer ("),
        record("Jordan Lee"),
        server(")"),
      ]),
    ).toEqual([
      "lou[Here is a text.]",
      "draft: Hi Jordan, it is $180 installed.\nThanks!",
      "server[Filled in from a customer (]record[“Jordan Lee”]server[)]",
    ]);
  });

  it("shows a draft that opens the answer", () => {
    expect(read([{ kind: "draft", text: "" }, record("Jordan", "words", true), { kind: "draft", text: ", see you Monday." }])).toEqual([
      "draft: Jordan, see you Monday.",
    ]);
  });

  it("writes one full stop after a value that ends in one", () => {
    expect(read([lou("It starts at "), record("2:30 p.m.", "value"), lou(". Then lunch.")])).toEqual([
      "lou[It starts at ]record[2:30 p.m.]lou[ Then lunch.]",
    ]);
    expect(read([lou("They wrote "), record("Call me."), lou(".")])).toEqual(["lou[They wrote ]record[“Call me.”]lou[.]"]);
  });

  it("reads a figure the server worked out as a record's value, and its other words as its own", () => {
    expect(read([lou("Together: "), { kind: "server", text: "$515.00", shape: "value" }, server(" (amount)"), lou(".")])).toEqual([
      "lou[Together: ]record[$515.00]server[ (amount)]lou[.]",
    ]);
  });

  it("marks what Lou worked out itself", () => {
    expect(read([lou("That comes to "), { kind: "own", text: "$297.50" }, lou(".")])).toEqual(["lou[That comes to ]own[$297.50]lou[.]"]);
  });

  it("keeps the lines of a record's own words", () => {
    expect(read([record("Door code 4411\nRing twice")])).toEqual(["record[“Door code 4411]", "record[Ring twice”]"]);
  });
});
