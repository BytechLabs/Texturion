import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

export interface ZipEntry {
  /** Folders are written with `/`. */
  path: string;
  modified: Date;
  /** Text gets much smaller. Photos and recordings are compressed already. */
  compress: boolean;
  chunks: AsyncIterable<Uint8Array>;
}

/**
 * Zips entries one after another while they are being read, so an export never has to fit
 * in memory. Limited to 4 GB and 65,535 entries, which is where the format needs its larger
 * form.
 */
export function zipStream(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array> {
  const chunks = zipChunks(entries);
  return new ReadableStream({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}

async function* zipChunks(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array, void> {
  const written: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    written.push(chunk);
  });
  for await (const entry of entries) {
    const file = entry.compress ? new ZipDeflate(entry.path) : new ZipPassThrough(entry.path);
    file.mtime = entry.modified;
    zip.add(file);
    for await (const chunk of entry.chunks) {
      file.push(chunk);
      yield* written.splice(0);
    }
    file.push(new Uint8Array(), true);
    yield* written.splice(0);
  }
  zip.end();
  yield* written.splice(0);
}
