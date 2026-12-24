/** The database answers with at most this many rows, whatever a query asks for. */
const ROWS_PER_READ = 1000;

/** Every row of a query that `readPage` limits to the rows from `first` to `last`. */
export async function readAll<Row>(
  readPage: (first: number, last: number) => Promise<Row[]>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const more = await readPage(rows.length, rows.length + ROWS_PER_READ - 1);
    rows.push(...more);
    if (more.length < ROWS_PER_READ) return rows;
  }
}
