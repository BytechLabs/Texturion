import type { SupabaseClient } from "@supabase/supabase-js";
import { mmsFileExtension } from "@loonext/shared";

import { assertEgressWithinAllowance } from "../attachments/egress";
import { VOICEMAILS_BUCKET } from "../messaging/inbound-ring";
import { MMS_BUCKET } from "../messaging/media";
import { ATTACHMENTS_BUCKET } from "../routes/core/attachments";
import { unwrap } from "../routes/core/http";
import { EXPORTS_BUCKET } from "../storage/buckets";
import { EXPORT_TABLES } from "./export-tables";
import type { ZipEntry } from "./zip-stream";

const FILES_FOLDER = "Photos and files";
const NO_CUSTOMER_FOLDER = "No customer";
const LONGEST_FOLDER_NAME = 80;

const BUCKETS = {
  attachment: ATTACHMENTS_BUCKET,
  mms: MMS_BUCKET,
  voicemail: VOICEMAILS_BUCKET,
};

interface StoredFile {
  kind: keyof typeof BUCKETS;
  id: string;
  /** The customer's name or number, or the task's title when it has no customer. */
  folder: string | null;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number;
  storage_path: string;
  created_at: string;
}

export interface ReadyExport {
  company_id: string;
  storage_prefix: string;
  stored_files: Record<string, string>;
  completed_at: string;
}

/**
 * What goes in one of an export's zips. The first holds the spreadsheets, and each holds
 * its share of the files. Throws before anything is sent when the workspace has used up
 * its downloads.
 */
export async function exportZipEntries(
  db: SupabaseClient,
  row: ReadyExport,
  zip: { number: number; total: number },
  timeZone: string,
): Promise<AsyncGenerator<ZipEntry>> {
  const files = unwrap<StoredFile[]>(
    await db.rpc("api_workspace_export_zip_files", {
      p_company: row.company_id,
      p_before: row.completed_at,
      p_zip: zip.number,
      p_zips: zip.total,
    }),
    "workspace export files",
  ).map((file) => ({ ...file, bucket: BUCKETS[file.kind], path: storagePath(file) }));
  await assertEgressWithinAllowance(
    db,
    row.company_id,
    files.map(({ bucket, path, size_bytes }) => ({ bucket, path, sizeBytes: size_bytes })),
  );

  async function* entries() {
    if (zip.number === 1) yield* spreadsheets(db, row);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" });
    const taken = new Set<string>();
    const missing: string[] = [];
    for (const file of files) {
      const modified = new Date(file.created_at);
      const path = freePath(
        `${FILES_FOLDER}/${safeName(file.folder).slice(0, LONGEST_FOLDER_NAME).trim() || NO_CUSTOMER_FOLDER}`,
        `${day.format(modified)} ${fileName(file)}`,
        taken,
      );
      const { data } = await db.storage.from(file.bucket).download(file.path).asStream();
      if (data) yield { path, modified, compress: false, chunks: data };
      else missing.push(path);
    }
    if (missing.length > 0) {
      yield {
        path: "Files that could not be read.txt",
        modified: new Date(),
        compress: true,
        chunks: oneChunk(missing.join("\r\n")),
      };
    }
  }
  return entries();
}

async function* spreadsheets(db: SupabaseClient, row: ReadyExport): AsyncGenerator<ZipEntry> {
  const modified = new Date(row.completed_at);
  for (const { table, fileName: name } of EXPORT_TABLES) {
    const parts = Object.keys(row.stored_files)
      .filter((part) => part.replace(/-\d+\.\w+$/, "") === table)
      .toSorted();
    if (parts.length === 0) continue;
    yield {
      path: `${name}${parts[0].slice(parts[0].lastIndexOf("."))}`,
      modified,
      compress: true,
      chunks: joinParts(db, parts.map((part) => `${row.storage_prefix}/${row.stored_files[part]}`)),
    };
  }
}

async function* joinParts(db: SupabaseClient, paths: string[]): AsyncGenerator<Uint8Array> {
  for (const [index, path] of paths.entries()) {
    // A part ends without a line break.
    if (index > 0) yield* oneChunk("\r\n");
    const { data, error } = await db.storage.from(EXPORTS_BUCKET).download(path).asStream();
    if (error) throw new Error(`export part ${path} could not be read: ${error.message}`);
    yield* data;
  }
}

async function* oneChunk(text: string): AsyncGenerator<Uint8Array> {
  yield new TextEncoder().encode(text);
}

function storagePath(file: StoredFile): string {
  return file.kind === "mms" ? file.storage_path.replace(/^mms-media\//, "") : file.storage_path;
}

function fileName(file: StoredFile): string {
  const named = safeName(file.file_name);
  if (named) return named;
  const extension = mmsFileExtension(file.content_type);
  const kind = file.content_type?.split("/")[0];
  const name = kind === "image" ? "photo" : (kind === "video" ? "video" : "file");
  return extension ? `${name}.${extension}` : name;
}

/** Without the characters Windows and macOS refuse in a file name. */
export function safeName(name: string | null): string {
  return (name ?? "")
    .replaceAll(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/^[ .]+|[ .]+$/g, "");
}

/** Two photos can share a day and a name. Windows treats capitals as the same letter. */
function freePath(folder: string, name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let path = `${folder}/${name}`;
  for (let copy = 2; taken.has(path.toLowerCase()); copy += 1) {
    path = `${folder}/${stem} (${copy})${extension}`;
  }
  taken.add(path.toLowerCase());
  return path;
}
