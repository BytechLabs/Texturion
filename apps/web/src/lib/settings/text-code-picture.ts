import { TEXT_CODE_SIZE, textCode } from "@loonext/shared";

/** Each square in pixels: about 10 inches across when printed at 120 dots an inch, and still sharp. */
const SQUARE = 36;
/** A camera needs four light squares all around. */
const MARGIN = 4 * SQUARE;
const WIDTH = (TEXT_CODE_SIZE + 8) * SQUARE;
const WORDS_HEIGHT = 150;
const WORDS_SIZE = 88;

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
  const family = getComputedStyle(document.body).fontFamily;
  for (const [line, middle] of [[words, MARGIN], [label, canvas.height - MARGIN]] as const) {
    paper.font = `600 ${WORDS_SIZE}px ${family}`;
    // French needs smaller letters, never squeezed ones.
    const size = Math.min(WORDS_SIZE, WORDS_SIZE * TEXT_CODE_SIZE * SQUARE / paper.measureText(line).width);
    paper.font = `600 ${size}px ${family}`;
    paper.fillText(line, WIDTH / 2, middle);
  }
  return new Promise((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
}
