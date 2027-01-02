import { TEXT_CODE_SIZE, textCode } from "@loonext/shared";

/** Each square in pixels: about 10 inches across when printed at 120 dots an inch, and still sharp. */
const SQUARE = 36;
/** A camera needs four light squares all around. */
const MARGIN = 4 * SQUARE;
const WIDTH = (TEXT_CODE_SIZE + 8) * SQUARE;
const WORDS_HEIGHT = 150;

/**
 * The picture a business prints (D367): what to do, the code, and the number for
 * whoever would rather type it. Always black on white, because it goes on paper.
 */
export function drawTextCode({ number, words, label }: {
  number: string;
  /** "Scan to text us", in the language of the business. */
  words: string;
  /** The number as people read it. */
  label: string;
}): Promise<Blob | null> {
  const code = textCode(number);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = MARGIN + WORDS_HEIGHT + TEXT_CODE_SIZE * SQUARE + WORDS_HEIGHT + MARGIN;
  const paper = canvas.getContext("2d");
  if (!code || !paper) return Promise.resolve(null);

  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.fillStyle = "#000";
  const top = MARGIN + WORDS_HEIGHT;
  for (const [row, line] of code.entries()) {
    for (const [column, isDark] of line.entries()) {
      if (isDark) paper.fillRect(MARGIN + column * SQUARE, top + row * SQUARE, SQUARE, SQUARE);
    }
  }
  paper.textAlign = "center";
  paper.textBaseline = "middle";
  paper.font = `600 88px ${getComputedStyle(document.body).fontFamily}`;
  const room = TEXT_CODE_SIZE * SQUARE;
  paper.fillText(words, WIDTH / 2, MARGIN, room);
  paper.fillText(label, WIDTH / 2, canvas.height - MARGIN, room);
  return new Promise((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
}
