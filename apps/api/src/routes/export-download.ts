import type { SupabaseClient } from "@supabase/supabase-js";
import { companySettingDefault } from "@loonext/shared";
import { Hono } from "hono";

import { purposeKey } from "../auth/purpose-key";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { publicLinkGuard } from "../public-links/guard";
import { exportZipEntries, safeName } from "../workspace/export-zip";
import type { ReadyExport } from "../workspace/export-zip";
import { zipStream } from "../workspace/zip-stream";
import { unwrapOptional } from "./core/http";

const LINK_PURPOSE = "loonext:export-download:v1";

const LINK_ENDED = {
  en: "This download link has ended. Open Settings, then Workspace, for a new one.",
  fr: "Ce lien de téléchargement n’est plus valide. Ouvrez Paramètres, puis Espace de travail, pour en obtenir un nouveau.",
};

interface CompanyNaming {
  name: string;
  timezone: string | null;
}

interface FinishedExport {
  id: string;
  company_id: string;
  completed_at: string | null;
  zip_sizes?: number[] | null;
}

/**
 * GET /export-download/:id/:number sends one zip of a workspace's export. A browser follows
 * the link, so it cannot carry a sign-in: the signature in it is the permission.
 */
export const exportDownloadRoutes = new Hono<AppEnv>();

exportDownloadRoutes.use("/export-download/*", publicLinkGuard());

exportDownloadRoutes.get("/export-download/:id/:number", async (c) => {
  const env = getEnv(c.env);
  const { id, number } = c.req.param();
  const until = c.req.query("until") ?? "";
  const french = c.req.header("Accept-Language")?.trim().toLowerCase().startsWith("fr") === true;
  const ended = () => c.text(french ? LINK_ENDED.fr : LINK_ENDED.en, 404);

  const signature = fromHex(c.req.query("signature") ?? "");
  const signed = await crypto.subtle.verify(
    "HMAC",
    await purposeKey(env, LINK_PURPOSE),
    signature,
    signedText(id, number, until),
  );
  if (!signed || Number(until) <= Date.now()) return ended();

  const db = getDb(env);
  const row = unwrapOptional<FinishedExport & ReadyExport>(
    await db
      .from("data_exports")
      .select("id,company_id,storage_prefix,stored_files,completed_at,zip_sizes")
      .eq("id", id)
      .eq("kind", "workspace")
      .eq("status", "ready")
      .is("erasure_revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle(),
    "workspace export lookup",
  );
  if (!row) return ended();

  const company = await companyNaming(db, row.company_id);
  const timeZone = company.timezone ?? companySettingDefault("timezone");
  const zip = { number: Number(number), total: row.zip_sizes?.length ?? 1 };
  const name = zipName(company.name, row.completed_at, timeZone, zip);
  return new Response(zipStream(await exportZipEntries(db, row, zip, timeZone)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition":
        `attachment; filename="${name.replaceAll(/[^\u0020-\u007E]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});

/** One link for each zip of a finished export, good until `until`. */
export async function exportZipLinks(
  env: Env,
  db: SupabaseClient,
  row: FinishedExport,
  until: number,
): Promise<{ name: string; url: string; size_bytes: number }[]> {
  if (row.completed_at === null) return [];
  const company = await companyNaming(db, row.company_id);
  const timeZone = company.timezone ?? companySettingDefault("timezone");
  const key = await purposeKey(env, LINK_PURPOSE);
  const completedAt = row.completed_at;
  const sizes = row.zip_sizes ?? [0];
  return Promise.all(sizes.map(async (bytes, index) => {
    const number = index + 1;
    const signature = await crypto.subtle.sign("HMAC", key, signedText(row.id, String(number), String(until)));
    return {
      name: zipName(company.name, completedAt, timeZone, { number, total: sizes.length }),
      url: `${env.API_ORIGIN}/export-download/${row.id}/${number}?until=${until}&signature=${toHex(signature)}`,
      size_bytes: bytes,
    };
  }));
}

async function companyNaming(db: SupabaseClient, companyId: string): Promise<CompanyNaming> {
  const company = unwrapOptional<CompanyNaming>(
    await db.from("companies").select("name,timezone").eq("id", companyId).maybeSingle(),
    "company name lookup",
  );
  return company ?? { name: "Loonext", timezone: null };
}

/** "Harbour Painting 2026-12-24.zip", with a number when there is more than one. */
function zipName(
  company: string,
  completedAt: string,
  timeZone: string,
  zip: { number: number; total: number },
): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(new Date(completedAt));
  return `${safeName(company)} ${day}${zip.total > 1 ? ` (${zip.number})` : ""}.zip`;
}

function signedText(id: string, number: string, until: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(new TextEncoder().encode(`${id}/${number}/${until}`));
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array((text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)));
}
