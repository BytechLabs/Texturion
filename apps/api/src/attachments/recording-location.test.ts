import { describe, expect, it } from "vitest";

import { box, timesPlaced, videoInPieces, videoWithPlace } from "../test/recording-fixtures";
import { stripLocation } from "./location";

const text = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

describe("a video doesn't say where it was made (D343)", () => {
  it.each([{}, { sameSize: true }, { short: true }, { wide: true }])(
    "blanks the place beside the recording and the one a drone writes every second (%o)",
    (options) => {
      const { bytes, picture, pictureBytes } = videoWithPlace(options);
      const length = bytes.length;
      expect(timesPlaced(bytes)).toBe(13);

      expect(stripLocation(bytes, "video/mp4")).toBe(true);

      expect(timesPlaced(bytes)).toBe(0);
      expect(bytes).toHaveLength(length);
      for (const at of picture) {
        expect([...bytes.subarray(at, at + pictureBytes.length)]).toEqual(pictureBytes);
      }
      expect(text(bytes)).toContain("vide");
      expect(text(bytes)).not.toContain("tref");
    },
  );

  it("does it for one written piece by piece, as a dashcam does", () => {
    const { bytes, picture, pictureBytes } = videoInPieces();
    expect(timesPlaced(bytes)).toBe(3);
    expect(stripLocation(bytes, "video/mp4")).toBe(true);
    expect(timesPlaced(bytes)).toBe(0);
    expect([...bytes.subarray(picture, picture + pictureBytes.length)]).toEqual(pictureBytes);
  });

  it("goes by what the file holds, not by what it is called", () => {
    const { bytes } = videoWithPlace();
    stripLocation(bytes, "image/heic");
    expect(timesPlaced(bytes)).toBe(0);
  });

  it("keeps what lies between when it can't tell where the picture is, and blanks the rest", () => {
    const { bytes } = videoWithPlace();
    const at = text(bytes).indexOf("stsc");
    bytes.set([0x78, 0x78, 0x78, 0x78], at);
    stripLocation(bytes, "video/mp4");
    expect(text(bytes)).toContain("PICTURE!");
    expect(timesPlaced(bytes)).toBe(3);
  });

  it("never blanks picture because another list points at it", () => {
    const { bytes, picture, pictureBytes } = videoWithPlace();
    const at = text(bytes).lastIndexOf("stco");
    new DataView(bytes.buffer).setUint32(at + 12, picture[0]);
    new DataView(bytes.buffer).setUint32(at + 16, 0);
    stripLocation(bytes, "video/mp4");
    expect([...bytes.subarray(picture[0], picture[0] + pictureBytes.length)]).toEqual(pictureBytes);
    expect(text(bytes).slice(4, 8)).toBe("ftyp");
  });

  it("leaves a recording without a place exactly as it was", () => {
    const bytes = new Uint8Array([
      ...box("ftyp", [1, 2, 3, 4]),
      ...box("moov", box("mvhd", [5]), box("trak", box("tkhd", [6]), box("tref", [7]))),
      ...box("mdat", [8, 9]),
    ]);
    const before = bytes.slice();
    expect(stripLocation(bytes, "video/quicktime")).toBe(false);
    expect(bytes).toEqual(before);
  });

  it("does the same for a voice note", () => {
    const { bytes } = videoWithPlace();
    stripLocation(bytes, "audio/mp4");
    expect(timesPlaced(bytes)).toBe(0);
  });

  it("leaves a file it can't read as it is, and never runs past its end", () => {
    const { bytes } = videoWithPlace({ wide: true });
    for (let end = 0; end < bytes.length; end += 7) {
      const cut = bytes.slice(0, end);
      expect(() => stripLocation(cut, "video/mp4")).not.toThrow();
      expect(cut).toHaveLength(end);
    }
    const words = new TextEncoder().encode("not a video at all, only words in a row");
    expect(stripLocation(words, "video/mp4")).toBe(false);
  });

  it("stays quick with a file made to keep it busy", () => {
    const size = 5 * 1024 * 1024;
    const { bytes } = videoWithPlace();
    const at = text(bytes).lastIndexOf("trak") - 4;
    const greedy = bytes.slice(at, at + new DataView(bytes.buffer).getUint32(at));
    const sizes = text(greedy).indexOf("stsz");
    new DataView(greedy.buffer).setUint32(sizes + 8, 0xFF_FF_FF_FF);
    const many = Math.floor(size / 2 / greedy.length);
    const file = new Uint8Array(size);
    file.set(box("ftyp", [0x69, 0x73, 0x6F, 0x6D]));
    new DataView(file.buffer).setUint32(12, 8 + many * greedy.length);
    file.set([0x6D, 0x6F, 0x6F, 0x76], 16);
    for (let i = 0; i < many; i += 1) file.set(greedy, 20 + i * greedy.length);
    const started = performance.now();
    stripLocation(file, "video/mp4");
    expect(performance.now() - started).toBeLessThan(1_500);
    expect(timesPlaced(file)).toBe(0);
  });

  it("stops soon when a table claims more than the file holds", () => {
    const { bytes } = videoWithPlace({ sameSize: true });
    const at = text(bytes).lastIndexOf("stsz");
    new DataView(bytes.buffer).setUint32(at + 8, 0xFF_FF_FF_FF);
    new DataView(bytes.buffer).setUint32(at + 12, 0xFF_FF_FF_FF);
    const started = performance.now();
    stripLocation(bytes, "video/mp4");
    expect(performance.now() - started).toBeLessThan(200);
  });
});
