import type { SupabaseClient } from "@supabase/supabase-js";
import { companySettingDefault, formatPhone, isAllowedImageType, mmsMediaKind, zonedToInstant } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { assertEgressWithinAllowance } from "../attachments/egress";
import { escapeHtml } from "../email/html";
import { ApiError } from "../http/errors";
import { MMS_BUCKET } from "../messaging/media";
import { resolveActorNames } from "../routes/core/attribution";
import { unwrap, unwrapOptional } from "../routes/core/http";
import { CUSTOMER_DOCUMENT_WORDS } from "./customer-document-words";
import type { CustomerDocumentWords } from "./customer-document-words";
import { safeName } from "./export-zip";

const ROWS_PER_READ = 1000;
/** Each photo is a request to storage, and one Worker run is allowed a thousand of them. */
const MOST_PHOTOS = 500;

const STYLE = `
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 720px; margin: 32px auto; padding: 0 16px; color: #1a1a1a; }
  h1 { font-size: 22px; line-height: 1.25; margin: 0 0 8px; }
  h2 { font-size: 15px; margin: 28px 0 4px; }
  h2::first-letter { text-transform: uppercase; }
  p { margin: 0 0 4px; }
  table { border-collapse: collapse; width: 100%; }
  td { padding: 6px 12px 6px 0; vertical-align: top; }
  tr { break-inside: avoid; }
  .time { white-space: nowrap; width: 72px; color: #565656; }
  .who { width: 160px; font-weight: 600; }
  .said { white-space: pre-wrap; overflow-wrap: anywhere; }
  .undelivered { font-weight: 600; }
  img { display: block; max-width: 100%; max-height: 420px; margin: 6px 0; }
  footer { margin-top: 32px; color: #565656; font-size: 13px; }
  @media (max-width: 480px) { td { display: inline-block; padding: 0 8px 0 0; width: auto; } .said { display: block; padding-bottom: 12px; } }
`;

export interface CustomerDocumentRequest {
  companyId: string;
  contactId: string;
  locale: Locale;
  /** Calendar days in the business's time zone. Both are in it. Left out, everything is. */
  from?: string;
  to?: string;
}

interface StoredFile {
  content_type: string;
  size_bytes: number | null;
  storage_path: string;
  quarantined_at: string | null;
}

interface MessageRow {
  direction: "inbound" | "outbound";
  body: string | null;
  status: string;
  automated: boolean;
  sent_by_user_id: string | null;
  created_at: string;
  message_attachments: StoredFile[];
}

interface CallRow {
  direction: "inbound" | "outbound";
  outcome: "answered" | "missed" | "voicemail" | null;
  answered_by_user_id: string | null;
  voicemail_transcript: string | null;
  voicemail_deleted_at: string | null;
  started_at: string;
}

interface Entry {
  at: Date;
  who: string;
  said: string;
  isUndelivered: boolean;
  files: StoredFile[];
}

interface DateRange {
  after?: string;
  before?: string;
}

interface PageContent {
  customer: string;
  /** Null when the number already stands in for the name. */
  phone: string | null;
  company: string;
  timeZone: string;
  locale: Locale;
  words: CustomerDocumentWords;
  entries: Entry[];
  photos: Set<StoredFile>;
  photosLeftOut: "tooMany" | "noDownloads" | null;
}

interface CustomerDocument {
  /** What the file is called when it is saved. */
  name: string;
  chunks: AsyncGenerator<Uint8Array, void>;
}

/**
 * Every text, photo and call with one customer as one page that prints, for a dispute or an
 * insurance claim. The photos are inside it and it loads nothing, so it opens the same on
 * anybody's computer. The crew's private notes are never in it. Null once the customer has
 * been erased.
 */
export async function customerDocument(
  db: SupabaseClient,
  request: CustomerDocumentRequest,
): Promise<CustomerDocument | null> {
  const [companyRow, contactRow] = await Promise.all([
    db.from("companies").select("name,timezone").eq("id", request.companyId).maybeSingle(),
    db
      .from("contacts")
      .select("name,phone_e164")
      .eq("company_id", request.companyId)
      .eq("id", request.contactId)
      .maybeSingle(),
  ]);
  const company = unwrapOptional<{ name: string; timezone: string | null }>(companyRow, "company lookup");
  const contact = unwrapOptional<{ name: string | null; phone_e164: string }>(contactRow, "contact lookup");
  if (!company || !contact) return null;

  const words = CUSTOMER_DOCUMENT_WORDS[request.locale];
  const timeZone = company.timezone ?? companySettingDefault("timezone");
  const range = {
    after: request.from ? startOfDay(request.from, 0, timeZone) : undefined,
    before: request.to ? startOfDay(request.to, 1, timeZone) : undefined,
  };
  const [messages, calls] = await Promise.all([
    readMessages(db, request, range),
    readCalls(db, request, range),
  ]);
  const names = await resolveActorNames(db, [
    ...messages.map((row) => row.sent_by_user_id),
    ...calls.map((row) => row.answered_by_user_id),
  ]);

  const customer = contact.name?.trim() || formatPhone(contact.phone_e164);
  const sender = (row: MessageRow) => {
    if (row.direction === "inbound") return customer;
    if (row.automated) return words.automatic(company.name);
    const name = names.get(row.sent_by_user_id ?? "");
    return name ? `${name}, ${company.name}` : company.name;
  };
  const entries: Entry[] = [
    ...messages.map((row) => ({
      at: new Date(row.created_at),
      who: sender(row),
      said: row.body ?? "",
      isUndelivered: row.status === "failed",
      files: row.message_attachments,
    })),
    ...calls.map((row) => ({
      at: new Date(row.started_at),
      who: row.direction === "inbound" ? customer : company.name,
      said: describeCall(row, names.get(row.answered_by_user_id ?? ""), words),
      isUndelivered: false,
      files: [],
    })),
  ].toSorted((a, b) => a.at.getTime() - b.at.getTime());

  const photos = await allowedPhotos(db, request.companyId, entries);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(new Date());
  return {
    name: `${safeName(customer)} ${day}.html`,
    chunks: encode(page(db, {
      customer,
      phone: contact.name?.trim() ? formatPhone(contact.phone_e164) : null,
      company: company.name,
      timeZone,
      locale: request.locale,
      words,
      entries,
      ...photos,
    })),
  };
}

/** The instant a calendar day starts in the business's time zone, `later` days after `day`. */
function startOfDay(day: string, later: number, timeZone: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + later);
  const civil = { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
  return new Date(zonedToInstant(civil, { h: 0, mi: 0 }, timeZone)).toISOString();
}

async function readMessages(
  db: SupabaseClient,
  request: CustomerDocumentRequest,
  range: DateRange,
): Promise<MessageRow[]> {
  return readAll(async (first, last) => {
    let query = db
      .from("messages")
      .select("direction,body,status,automated,sent_by_user_id,created_at,conversations!inner(contact_id),message_attachments(content_type,size_bytes,storage_path,quarantined_at)")
      .eq("company_id", request.companyId)
      .eq("conversations.contact_id", request.contactId)
      .is("conversations.deleted_at", null)
      .in("direction", ["inbound", "outbound"])
      .is("deleted_at", null);
    if (range.after) query = query.gte("created_at", range.after);
    if (range.before) query = query.lt("created_at", range.before);
    const rows = await query.order("created_at").order("id").range(first, last);
    return unwrap<MessageRow[]>(rows, "customer document messages");
  });
}

async function readCalls(
  db: SupabaseClient,
  request: CustomerDocumentRequest,
  range: DateRange,
): Promise<CallRow[]> {
  return readAll(async (first, last) => {
    let query = db
      .from("calls")
      .select("direction,outcome,answered_by_user_id,voicemail_transcript,voicemail_deleted_at,started_at")
      .eq("company_id", request.companyId)
      .eq("contact_id", request.contactId)
      .is("deleted_at", null);
    if (range.after) query = query.gte("started_at", range.after);
    if (range.before) query = query.lt("started_at", range.before);
    const rows = await query.order("started_at").order("id").range(first, last);
    return unwrap<CallRow[]>(rows, "customer document calls");
  });
}

async function readAll<Row>(
  readPage: (first: number, last: number) => Promise<Row[]>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const more = await readPage(rows.length, rows.length + ROWS_PER_READ - 1);
    rows.push(...more);
    if (more.length < ROWS_PER_READ) return rows;
  }
}

function describeCall(call: CallRow, answeredBy: string | undefined, words: CustomerDocumentWords): string {
  const transcript = call.voicemail_deleted_at === null ? call.voicemail_transcript?.trim() : undefined;
  if (transcript) return words.voicemail(transcript);
  switch (call.outcome) {
    case "answered": {
      return words.answered(call.direction === "inbound" ? answeredBy : undefined);
    }
    case "voicemail": {
      return words.wentToVoicemail;
    }
    case "missed": {
      return words.missed;
    }
    default: {
      return words.called;
    }
  }
}

function isPhoto(file: StoredFile): boolean {
  return file.quarantined_at === null && isAllowedImageType(file.content_type);
}

function storagePath(file: StoredFile): string {
  return file.storage_path.replace(/^mms-media\//, "");
}

/** Photos count toward the workspace's downloads. Without any left, the words still go out. */
async function allowedPhotos(
  db: SupabaseClient,
  companyId: string,
  entries: Entry[],
): Promise<{ photos: Set<StoredFile>; photosLeftOut: "tooMany" | "noDownloads" | null }> {
  const all = entries.flatMap((entry) => entry.files.filter(isPhoto));
  const photos = all.slice(0, MOST_PHOTOS);
  try {
    await assertEgressWithinAllowance(
      db,
      companyId,
      photos.map((file) => ({ bucket: MMS_BUCKET, path: storagePath(file), sizeBytes: file.size_bytes })),
    );
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "usage_cap_reached") throw error;
    return { photos: new Set(), photosLeftOut: "noDownloads" };
  }
  return { photos: new Set(photos), photosLeftOut: all.length > photos.length ? "tooMany" : null };
}

async function* encode(html: AsyncGenerator<string, void>): AsyncGenerator<Uint8Array, void> {
  const encoder = new TextEncoder();
  for await (const part of html) yield encoder.encode(part);
}

async function* page(db: SupabaseClient, content: PageContent): AsyncGenerator<string, void> {
  const { customer, phone, company, timeZone, locale, words, entries, photos, photosLeftOut } = content;
  const dates = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "long" });
  const days = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "full" });
  const times = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: "short" });
  const zone = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "longGeneric" })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value ?? timeZone;
  const paragraph = (text: string) => `<p>${escapeHtml(text)}</p>\n`;
  const title = words.title(customer);

  yield `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
`;
  if (phone) yield paragraph(phone);
  yield paragraph(company);
  yield entries.length === 0
    ? paragraph(words.nothing)
    : paragraph(words.period(dates.format(entries[0].at), dates.format(entries.at(-1)!.at), zone));
  if (photosLeftOut) yield paragraph(words[photosLeftOut]);

  let openDay = "";
  for (const entry of entries) {
    const day = days.format(entry.at);
    if (day !== openDay) {
      yield `${openDay ? "</table>\n" : ""}<h2>${escapeHtml(day)}</h2>\n<table>\n`;
      openDay = day;
    }
    yield `<tr><td class="time">${escapeHtml(times.format(entry.at))}</td>` +
      `<td class="who">${escapeHtml(entry.who)}</td><td class="said">${escapeHtml(entry.said)}`;
    for (const file of entry.files) {
      yield* photos.has(file) ? photoHtml(db, file, words) : [` [${words.file[mmsMediaKind(file.content_type)]}]`];
    }
    if (entry.isUndelivered) yield ` <span class="undelivered">${words.undelivered}</span>`;
    yield "</td></tr>\n";
  }
  if (openDay) yield "</table>\n";
  yield `<footer>${escapeHtml(words.madeOn(dates.format(new Date())))}</footer>\n</body>\n</html>\n`;
}

async function* photoHtml(
  db: SupabaseClient,
  file: StoredFile,
  words: CustomerDocumentWords,
): AsyncGenerator<string, void> {
  const { data } = await db.storage.from(MMS_BUCKET).download(storagePath(file)).asStream();
  if (!data) {
    yield ` [${words.photoMissing}]`;
    return;
  }
  yield `<img alt="${words.file.image}" src="data:${escapeHtml(file.content_type)};base64,`;
  // Base64 is written three bytes at a time, and a chunk can end in the middle of three.
  let rest = Buffer.alloc(0);
  for await (const chunk of data) {
    const bytes = Buffer.concat([rest, chunk]);
    const whole = bytes.length - (bytes.length % 3);
    yield bytes.subarray(0, whole).toString("base64");
    rest = bytes.subarray(whole);
  }
  yield `${rest.toString("base64")}">`;
}
