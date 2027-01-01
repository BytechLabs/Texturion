/** Lines that differ only in the spaces at their end are the same line. */
const same = (one: string, other: string) => one.trimEnd() === other.trimEnd();

/** For each line of `from`, the line of `to` it still is, or -1. The longest run of kept lines wins. */
function kept(from: string[], to: string[]): number[] {
  const length = Array.from({ length: from.length + 1 }, () => new Uint16Array(to.length + 1));
  for (let a = from.length - 1; a >= 0; a -= 1) {
    for (let b = to.length - 1; b >= 0; b -= 1) {
      length[a][b] = same(from[a], to[b])
        ? length[a + 1][b + 1] + 1
        : Math.max(length[a + 1][b], length[a][b + 1]);
    }
  }
  const at = from.map(() => -1);
  let a = 0;
  let b = 0;
  while (a < from.length && b < to.length) {
    if (same(from[a], to[b])) {
      at[a] = b;
      a += 1;
      b += 1;
    } else if (length[a + 1][b] >= length[a][b + 1]) a += 1;
    else b += 1;
  }
  return at;
}

/** Whether a line is the other one, or goes on from its last whole word. An empty one is spacing. */
function says(line: string, other: string): boolean {
  const start = other.trimEnd();
  return start !== "" && line.startsWith(start) && !/^[\p{L}\p{N}]/u.test(line.slice(start.length));
}

/** The lines of `text` from `start` up to `end` that aren't in `keeps`: the ones somebody wrote. */
const written = (text: string[], keeps: number[], start: number, end: number) =>
  text.slice(start, end).filter((_line, at) => !keeps.includes(start + at));

/**
 * Two people changed the same text. `was` is what I started from, `mine` what I wrote, and
 * `theirs` what is saved by now. A line one of them changed or took out follows them. When
 * both wrote in the same place, both stay, so nobody's words are lost.
 */
export function mergeText(was: string, mine: string, theirs: string): string {
  if (mine === theirs || was === theirs) return mine;
  if (was === mine) return theirs;
  const lines = (text: string) => (text === "" ? [] : text.split("\n"));
  const [base, my, their] = [lines(was), lines(mine), lines(theirs)];
  const inMine = kept(base, my);
  const inTheirs = kept(base, their);
  const merged: string[] = [];
  let [fromMine, fromTheirs] = [0, 0];
  for (let at = 0; at <= base.length; at += 1) {
    const isEnd = at === base.length;
    if (!isEnd && (inMine[at] === -1 || inTheirs[at] === -1)) continue;
    const [toMine, toTheirs] = isEnd ? [my.length, their.length] : [inMine[at], inTheirs[at]];
    const theirWords = written(their, inTheirs, fromTheirs, toTheirs);
    const myWords = written(my, inMine, fromMine, toMine);
    // The longer line is enough when it says all of the other one, as in a save sent twice.
    const mineToo = myWords.filter((line) => !theirWords.some((other) => same(line, other) || says(other, line)));
    merged.push(...theirWords.filter((line) => !mineToo.some((other) => says(other, line))), ...mineToo);
    if (!isEnd) merged.push(my[toMine]);
    [fromMine, fromTheirs] = [toMine + 1, toTheirs + 1];
  }
  return merged.join("\n");
}
