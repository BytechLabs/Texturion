/**
 * The QR code that starts a text to a business's number (D367).
 *
 * Every number we give out is "+1" and ten digits, so the code always holds
 * "sms:" and twelve characters. That fits one size (version 2, 25 squares a
 * side) at the "Q" level, which still reads with a quarter of it dirty or torn.
 * One size means no tables, and no library on the website or on Android.
 *
 * Ported to Kotlin in TextCode.kt against vectors/text-code.json. The iPhone
 * asks the system for the same code.
 */
export const TEXT_CODE_SIZE = 25;
const DATA_BYTES = 22;
const CHECK_BYTES = 22;
/** The level "Q" with each of the eight masks, as the standard writes them. */
const FORMATS = [0x35_5F, 0x30_68, 0x3F_31, 0x3A_06, 0x24_B4, 0x21_83, 0x2E_DA, 0x2B_ED] as const;
const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

type Grid = boolean[][];

/** What a phone's camera reads: open a new text to this number. */
export function textCodeLink(e164: string): string {
  return `sms:${e164}`;
}

/** The dark squares, row by row, or null for a number that isn't "+1" and ten digits. */
export function textCode(e164: string): Grid | null {
  if (!/^\+1\d{10}$/.test(e164)) return null;
  const { grid, isFixed } = emptyCode();
  placeBits(grid, isFixed, codewords(textCodeLink(e164)));
  return best(MASKS.map((_, mask) => masked(grid, isFixed, mask)));
}

function codewords(text: string): number[] {
  // Four bits "bytes", eight bits how many, the bytes, four bits "end".
  const bytes = [...new TextEncoder().encode(text)];
  const bits = [0x4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((byte) => [byte >> 4, byte & 15]), 0];
  const data = Array.from({ length: bits.length / 2 }, (_, at) => (bits[at * 2] << 4) | bits[at * 2 + 1]);
  for (let fill = 0xEC; data.length < DATA_BYTES; fill ^= 0xEC ^ 0x11) data.push(fill);
  return [...data, ...checkBytes(data)];
}

/** Multiplies in the field the standard counts in, 256 values over 0x11d. */
function times(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 7) * 0x1_1D);
    if ((b >> bit) & 1) product ^= a;
  }
  return product;
}

/** What lets a torn code be read: Reed and Solomon's remainder. */
function checkBytes(data: readonly number[]): number[] {
  const divisor = [...Array.from({ length: CHECK_BYTES - 1 }, () => 0), 1];
  let root = 1;
  for (let degree = 0; degree < CHECK_BYTES; degree++) {
    for (let at = 0; at < CHECK_BYTES; at++) {
      divisor[at] = times(divisor[at], root) ^ (divisor[at + 1] ?? 0);
    }
    root = times(root, 2);
  }
  const rest = Array.from({ length: CHECK_BYTES }, () => 0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    for (const [at, value] of divisor.entries()) rest[at] ^= times(value, factor);
  }
  return rest;
}

/** The three big squares, the small one and the dotted lines. What they cover holds no data. */
function emptyCode(): { grid: Grid; isFixed: Grid } {
  const size = TEXT_CODE_SIZE;
  const blank = () => Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const grid = blank();
  const isFixed = blank();
  const set = (row: number, column: number, isDark: boolean) => {
    if (row < 0 || column < 0 || row >= size || column >= size) return;
    grid[row][column] = isDark;
    isFixed[row][column] = true;
  };
  for (let at = 0; at < size; at++) {
    set(6, at, at % 2 === 0);
    set(at, 6, at % 2 === 0);
  }
  const square = (row: number, column: number, reach: number) => {
    for (let down = -reach; down <= reach; down++) {
      for (let across = -reach; across <= reach; across++) {
        const ring = Math.max(Math.abs(down), Math.abs(across));
        set(row + down, column + across, ring !== 4 && ring !== reach - (reach === 4 ? 2 : 1));
      }
    }
  };
  square(3, 3, 4);
  square(3, size - 4, 4);
  square(size - 4, 3, 4);
  square(size - 7, size - 7, 2);
  // Where the mask is written down, and the one square that is always dark.
  placeFormat(set, 0);
  return { grid, isFixed };
}

function placeFormat(set: (row: number, column: number, isDark: boolean) => void, format: number) {
  const size = TEXT_CODE_SIZE;
  for (let bit = 0; bit < 15; bit++) {
    const isDark = ((format >> bit) & 1) === 1;
    if (bit < 8) {
      set(bit < 6 ? bit : bit + 1, 8, isDark);
      set(8, size - 1 - bit, isDark);
    } else {
      set(8, bit === 8 ? 7 : 14 - bit, isDark);
      set(size - 15 + bit, 8, isDark);
    }
  }
  set(size - 8, 8, true);
}

/** Two columns at a time from the right, up and then down. */
function placeBits(grid: Grid, isFixed: Grid, bytes: readonly number[]) {
  const size = TEXT_CODE_SIZE;
  let bit = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    const goesUp = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const row = goesUp ? size - 1 - step : step;
      for (const column of [right, right - 1]) {
        if (isFixed[row][column]) continue;
        const byte = bytes[bit >> 3] ?? 0;
        grid[row][column] = ((byte >> (7 - (bit & 7))) & 1) === 1;
        bit += 1;
      }
    }
  }
}

function masked(grid: Grid, isFixed: Grid, mask: number): Grid {
  const flips = MASKS[mask];
  const next = grid.map((line, row) =>
    line.map((isDark, column) => isDark !== (!isFixed[row][column] && flips(row, column))));
  placeFormat((row, column, isDark) => { next[row][column] = isDark; }, FORMATS[mask]);
  return next;
}

function best(codes: readonly Grid[]): Grid {
  return codes.reduce((least, code) => (hardToRead(code) < hardToRead(least) ? code : least));
}

/** The standard's points for what confuses a camera: long runs, blocks, and false corners. */
function hardToRead(code: Grid): number {
  const size = TEXT_CODE_SIZE;
  const lines = [...code, ...code.map((_, column) => code.map((row) => row[column]))];
  let points = 0;
  for (const line of lines) {
    const drawn = line.map((isDark) => (isDark ? "1" : "0")).join("");
    for (const [run] of drawn.matchAll(/0{5,}|1{5,}/g)) points += run.length - 2;
    for (let at = 0; at + 11 <= size; at++) {
      const part = drawn.slice(at, at + 11);
      if (part === "10111010000" || part === "00001011101") points += 40;
    }
  }
  for (let row = 1; row < size; row++) {
    for (let column = 1; column < size; column++) {
      const here = code[row][column];
      if (here === code[row - 1][column] && here === code[row][column - 1] && here === code[row - 1][column - 1]) points += 3;
    }
  }
  const dark = code.flat().filter(Boolean).length;
  return points + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
}
