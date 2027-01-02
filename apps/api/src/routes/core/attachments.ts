/**
 * Generic attachment storage helpers (D19 / D28 / APP-FEATURES-V2 §2).
 *
 * The generic `attachments` table + private `attachments` bucket are the
 * SINGLE storage machinery for note-borne files — deliberately parallel to,
 * and separate from, the MMS `message_attachments` / `mms-media` path (which
 * stays intact). The table still CARRIES `owner_type='task'` rows (legacy,
 * pre-D28) and they keep reading/serving/deleting, but UPLOAD is notes-only:
 * D28 removed the standalone task ingress — a task's attachments are a
 * derived read view (source-message MMS + linked-note files + legacy rows),
 * never a third upload door.
 *
 * Constants here MUST match the schema-track bucket row (25 MB limit, MIME
 * allow-list) — the bucket is the hard ceiling, this is the API-layer gate
 * that rejects before signing/streaming (D19 §2.4).
 */
import { isAllowedImageType, isAllowedVideoType } from "@loonext/shared";
import { ApiError } from "../../http/errors";

/** Private bucket for note/task attachments (D19 §2.2). Distinct from mms-media. */
export const ATTACHMENTS_BUCKET = "attachments";

/** Per-file ceiling — the bucket `file_size_limit` (D19 §2.4). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** Soft cap: a note/task shouldn't become a dumping ground (D19 §2.4). */
export const MAX_ATTACHMENTS_PER_OWNER = 10;

/** Signed download-URL TTL (D19 §2.5: 60–300s). */
export const ATTACHMENT_SIGNED_URL_TTL_SECONDS = 300;

/**
 * The owner discriminators the generic table CARRIES (D19). Read paths
 * (list / signed URL / delete) accept all of them; existing
 * `owner_type='task'` rows keep working forever. `task_comment` (#689 E)
 * is a file on a task comment; it stays out of the conversation gallery.
 */
export const OWNER_TYPES = ["note", "task", "task_comment"] as const;
export type OwnerType = (typeof OWNER_TYPES)[number];

/**
 * The owner types UPLOAD accepts (D28): files enter through messages and
 * notes ONLY. `'task'` was removed from the ingress — a task shows a derived
 * union of its message's MMS media and its notes' files instead, so the
 * upload route 422s `owner_type='task'` with plain copy pointing at notes.
 * #689 E amends D28 for tasks: a task comment (`task_comment`) may carry files.
 */
export const UPLOAD_OWNER_TYPES = ["note", "task_comment"] as const;
export type UploadOwnerType = (typeof UPLOAD_OWNER_TYPES)[number];

/**
 * D19 §2.4 MIME allow-list: the realistic tradesperson set — a photo of a part,
 * a quote PDF, a spec sheet. Executables/scripts are rejected BEFORE signing.
 * Images and videos (D343) come from the list shared with the clients.
 */
const ALLOWED_EXACT_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  // Office / OpenDocument (D19 "Office/OpenDocument"):
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
]);

/**
 * True when `contentType` is in the D19 allow-list. Image types match by the
 * `image/` prefix (D19 `image/*`); all others are exact.
 *
 * `image/svg+xml` is DENIED despite the `image/` prefix: an SVG is an active
 * document (embedded `<script>`/`<foreignObject>`/event handlers), so serving
 * one inline via a signed URL is a stored-XSS vector. The realistic tradesperson
 * set (a photo of a part) never needs SVG, so it is excluded outright.
 */
export function isAllowedAttachmentType(contentType: string): boolean {
  const type = contentType.trim().toLowerCase();
  // #262: the image half is ENUMERATED, from the same list the Storage bucket
  // uses. A `startsWith("image/")` rule admitted image/tiff, image/avif and
  // image/bmp, none of which the bucket accepts and none of which the byte
  // sniffer has a signature for — so they reached storage.upload and came back
  // as a 500 instead of the 422 this function exists to produce.
  if (isAllowedImageType(type) || isAllowedVideoType(type)) return true;
  return ALLOWED_EXACT_TYPES.has(type);
}

/**
 * Reject a declared content-type not in the allow-list at the API boundary
 * (422), before any Storage write (D19 §2.4). Executables/scripts and any
 * unlisted type fall here.
 */
export function assertAllowedType(contentType: string): void {
  if (!isAllowedAttachmentType(contentType)) {
    throw new ApiError(
      "validation_failed",
      `content_type: ${contentType} is not an allowed attachment type.`,
    );
  }
}

/** Says that a smaller picture stands in for a file, never where it lies. */
export function previewFlag(previewPath: string | null | undefined): { has_preview?: true } {
  return previewPath ? { has_preview: true } : {};
}

/**
 * Sanitize a client-supplied filename for use as the trailing path segment:
 * keep a conservative charset, collapse the rest to '_', strip any path
 * separators (defense against `../` traversal in the object key), and bound
 * the length. Never empty (falls back to 'file').
 */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name; // drop any directory parts
  const cleaned = base
    .trim()
    .replaceAll(/[^A-Za-z0-9._-]+/g, "_")
    .replaceAll(/^_+|_+$/g, "")
    .slice(0, 120);
  return cleaned === "" ? "file" : cleaned;
}

/**
 * A canonical marker for "the bytes are a known executable / script". It is NOT
 * an allow-listed MIME (nothing declares this), so `bytesMatchDeclaredType`
 * always rejects a file whose bytes sniff to it — a renamed `.exe`/`.elf`/shell
 * script uploaded as `application/pdf` (or any allowed type) is refused BEFORE
 * signing (D19 §2.3), closing the "MZ-as-PDF" hole where a null-sniff was
 * silently trusted.
 */
export const EXECUTABLE_SNIFF = "application/x-executable";

/**
 * True when the leading bytes are a known native-executable or script signature
 * we must never accept, whatever the file was declared as (D19 §2.3). Covers:
 *   - PE/DOS  `MZ`                        (Windows .exe/.dll)
 *   - ELF     `\x7FELF`                   (Linux/Unix binaries)
 *   - Mach-O  the 4 fat/thin magics       (macOS binaries)
 *   - Java    `\xCA\xFE\xBA\xBE`          (class file — shares Mach-O fat magic)
 *   - Scripts `#!` shebang                (shell/perl/python launchers)
 */
function isExecutableSignature(startsWith: (sig: number[], offset?: number) => boolean): boolean {
  return (
    startsWith([0x4D, 0x5A]) || // MZ — PE/DOS executable
    startsWith([0x7F, 0x45, 0x4C, 0x46]) || // \x7F E L F
    startsWith([0xFE, 0xED, 0xFA, 0xCE]) || // Mach-O 32 BE / CA FE BA BE handled below
    startsWith([0xFE, 0xED, 0xFA, 0xCF]) || // Mach-O 64 BE
    startsWith([0xCE, 0xFA, 0xED, 0xFE]) || // Mach-O 32 LE
    startsWith([0xCF, 0xFA, 0xED, 0xFE]) || // Mach-O 64 LE
    startsWith([0xCA, 0xFE, 0xBA, 0xBE]) || // Mach-O fat / Java class
    startsWith([0x23, 0x21]) // #! shebang script
  );
}

/**
 * The four AMR storage-format headers, verbatim from RFC 4867 §5 (#317).
 *
 * Kept as an exact set rather than a `#!AMR` prefix so the exception cannot be
 * used as a way past the shebang check — see the call site.
 */
const AMR_HEADERS: readonly string[] = [
  "#!AMR\n",
  "#!AMR-WB\n",
  "#!AMR_MC1.0\n",
  "#!AMR-WB_MC1.0\n",
];

function isAmrHeader(
  startsWith: (sig: number[], offset?: number) => boolean,
): boolean {
  return AMR_HEADERS.some((header) =>
    startsWith(Array.from(header, (char) => char.charCodeAt(0))),
  );
}

/**
 * Sniff the content-type from the leading bytes (D19 §2.3: "Server re-validates
 * content-type from the bytes, never trusting the client-declared type").
 *
 * Returns a canonical MIME string for the file signatures the allow-list cares
 * about, `EXECUTABLE_SNIFF` when the bytes are a known executable/script (always
 * rejected downstream), or `null` when the bytes match no known signature. A
 * `null` is NOT a rejection on its own — many allowed types (text/plain,
 * text/csv, the various OpenXML/ODF payloads that are all ZIP containers) have
 * no distinctive magic beyond ZIP — so the route treats "sniff disagrees with a
 * concrete, different known type" as the reject signal, not "sniff couldn't
 * identify it". Executables are the exception: they have distinctive magic and
 * are ALWAYS rejected, never trusted-by-default.
 */
export function sniffContentType(bytes: Uint8Array): string | null {
  const startsWith = (sig: number[], offset = 0): boolean =>
    bytes.length >= offset + sig.length &&
    sig.every((byte, i) => bytes[offset + i] === byte);

  // AMR audio BEFORE the executable branch, because an AMR file's magic number
  // IS a shebang: RFC 4867 §5 gives it `#!AMR\n`, with `-WB` and `_MC1.0`
  // variants. Read as a script signature it makes every voice note a customer
  // texts in look like an executable.
  //
  // The four headers are matched EXACTLY, not by a `#!AMR` prefix. RFC 4867
  // defines exactly these, so nothing legitimate is excluded by being strict —
  // and a prefix rule would have let `#!AMRrm -rf /` through the branch whose
  // entire job is to catch that. Safe ahead of the shebang check because none of
  // these names an interpreter: there is no path in them, so no kernel would
  // honour one as a shebang, and we never execute stored bytes.
  if (isAmrHeader(startsWith)) return "audio/amr";

  // Executables / scripts FIRST — a renamed binary declared as any allowed type
  // must be caught, never fall through to the null-sniff "trust the declaration"
  // path (D19 §2.3). These magics are checked before the ZIP branch so a
  // self-extracting `MZ`-prefixed archive can't masquerade as an office doc.
  if (isExecutableSignature(startsWith)) return EXECUTABLE_SNIFF;

  // Images
  if (startsWith([0xFF, 0xD8, 0xFF])) return "image/jpeg";
  if (startsWith([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
    {return "image/png";}
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return "image/gif"; // GIF8
  if (
    startsWith([0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWith([0x57, 0x45, 0x42, 0x50], 8) // WEBP
  )
    {return "image/webp";}
  // PDF: %PDF
  if (startsWith([0x25, 0x50, 0x44, 0x46])) return "application/pdf";
  // ZIP container (PK\x03\x04) — covers application/zip AND every OpenXML/ODF
  // office doc (all ZIP-based). We can't disambiguate the office subtype from
  // magic alone, so this is reported as the generic zip signature.
  if (startsWith([0x50, 0x4B, 0x03, 0x04])) return "application/zip";
  // Legacy MS Office (OLE compound: D0 CF 11 E0 A1 B1 1A E1)
  if (startsWith([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]))
    {return "application/x-ole-storage";}
  return null;
}

/** MP4, QuickTime and 3GP open with the same `ftyp` box. */
export function isIsoMedia(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp";
}

/**
 * True when the bytes are consistent with the client-declared type (D19 §2.3).
 * Consistency, not exact equality, because ZIP-container office formats and
 * plain text share signatures:
 *   - a null sniff (no known magic) is accepted — the type is text/office/etc.
 *     with no distinctive header, and the declared type was already allow-listed;
 *   - an image/pdf declaration MUST match the sniffed image/pdf signature;
 *   - a ZIP-based office/zip declaration is accepted when the bytes are a ZIP;
 *   - anything where the sniff names a DIFFERENT concrete media class than the
 *     declaration is rejected (e.g. declared image/png, bytes are a PDF);
 *   - bytes that sniff to a known executable/script (EXECUTABLE_SNIFF) are
 *     ALWAYS rejected, whatever the declaration — a renamed .exe/.elf/.dll or a
 *     shell script uploaded as application/pdf never passes (D19 §2.3).
 */
export function bytesMatchDeclaredType(
  bytes: Uint8Array,
  declared: string,
): boolean {
  const sniffed = sniffContentType(bytes);
  // Known executable/script bytes are ALWAYS rejected, whatever was declared —
  // an .exe/.elf/.dll/shell script renamed to any allowed type never passes
  // (D19 §2.3). This must precede the null-trust path so it can never be
  // trusted-by-default.
  if (sniffed === EXECUTABLE_SNIFF) return false;
  if (sniffed === null) return true; // no distinctive magic — trust the allow-listed declaration
  const type = declared.trim().toLowerCase();

  if (sniffed.startsWith("image/")) return type === sniffed;
  // AMR bytes satisfy ANY declared audio type, not just audio/amr. What this
  // check is for is a binary wearing a media label, and a file that opens with
  // the AMR header is definitively not one. Beyond that, carriers disagree about
  // spelling — #189 exists because of audio/x-wav and audio/amr-nb — and
  // `audio/3gpp` is a legitimately allowed declaration for AMR-in-3GP content.
  // Refusing a customer's voice note over a subtype disagreement would be the
  // silent-drop failure, not a defence.
  if (sniffed === "audio/amr") return type.startsWith("audio/");
  if (sniffed === "application/pdf") return type === "application/pdf";
  if (sniffed === "application/zip") {
    // Any ZIP-container type: raw zip or an OpenXML/ODF office doc.
    return (
      type === "application/zip" ||
      type.startsWith("application/vnd.openxmlformats-officedocument") ||
      type.startsWith("application/vnd.oasis.opendocument")
    );
  }
  if (sniffed === "application/x-ole-storage") {
    // Legacy Office (.doc/.xls/.ppt) OLE container.
    return (
      type === "application/msword" ||
      type === "application/vnd.ms-excel" ||
      type === "application/vnd.ms-powerpoint"
    );
  }
  return false;
}

/**
 * Deterministic object key under the bucket (D19 §2.2):
 *   {company_id}/{owner_type}/{owner_id}/{uuid}-{safe_filename}
 * company_id is the LEADING segment so a single Storage RLS predicate
 * authorizes the whole tenant tree (D19 §2.3 defense-in-depth).
 * NOTE: this is the object key WITHOUT the `attachments/` bucket prefix — the
 * Storage API takes the key relative to the bucket.
 */
export function attachmentStoragePath(args: {
  companyId: string;
  ownerType: OwnerType;
  ownerId: string;
  uuid: string;
  fileName: string;
}): string {
  return `${args.companyId}/${args.ownerType}/${args.ownerId}/${args.uuid}-${safeFilename(args.fileName)}`;
}
