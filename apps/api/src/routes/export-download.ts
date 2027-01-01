import type { SupabaseClient } from "@supabase/supabase-js";
import { companySettingDefault } from "@loonext/shared";
import { Hono } from "hono";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { publicLinkGuard } from "../public-links/guard";
import { isSignedLink, signLink } from "../public-links/signature";
import { contentDisposition } from "../storage/disposition";
import { exportZipEntries, safeName } from "../workspace/export-zip";
import type { ReadyExport } from "../workspace/export-zip";
import { zipStream } from "../workspace/zip-stream";
import { unwrapOptional } from "./core/http";

const LINK_PURPOSE = "loonext:export-download:v1";

const LINK_ENDED = {
  en: "This download link has ended. Update the app or reload the page, then download the copy again in Settings, under Workspace.",
  fr: "Ce lien de téléchargement n’est plus valide. Mettez l’application à jour ou actualisez la page, puis téléchargez de nouveau la copie dans Paramètres, sous Espace de travail.",
};

interface CompanyNaming {
  name: string;
  timezone: string | null;
  locked_at: string | null;
}

interface FinishedExport {
  id: string;
  company_id: string;
  completed_at: string | null;
  zip_sizes?: number[] | null;
}

/** GET /export-download/:id/:number sends one zip of a workspace's export. */
export const exportDownloadRoutes = new Hono<AppEnv>();

exportDownloadRoutes.use("/export-download/*", publicLinkGuard());

exportDownloadRoutes.get("/export-download/:id/:number", async (c) => {
  const env = getEnv(c.env);
  const { id, number } = c.req.param();
  const until = c.req.query("until") ?? "";
  const french = c.req.header("Accept-Language")?.trim().toLowerCase().startsWith("fr") === true;
  const ended = () => c.text(french ? LINK_ENDED.fr : LINK_ENDED.en, 404);

  const signature = c.req.query("signature") ?? "";
  const isSigned = await isSignedLink(env, LINK_PURPOSE, `${id}/${number}/${until}`, signature);
  if (!isSigned || Number(until) <= Date.now()) return ended();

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
  if (company.locked_at) return ended();
  const timeZone = company.timezone ?? companySettingDefault("timezone");
  const zip = { number: Number(number), total: row.zip_sizes?.length ?? 1 };
  const name = zipName(company.name, row.completed_at, timeZone, zip);
  return new Response(zipStream(await exportZipEntries(db, row, zip, timeZone)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDisposition("attachment", name),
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
  const completedAt = row.completed_at;
  const sizes = row.zip_sizes ?? [0];
  return Promise.all(sizes.map(async (bytes, index) => {
    const number = index + 1;
    const signature = await signLink(env, LINK_PURPOSE, `${row.id}/${number}/${until}`);
    return {
      name: zipName(company.name, completedAt, timeZone, { number, total: sizes.length }),
      url: `${env.API_ORIGIN}/export-download/${row.id}/${number}?until=${until}&signature=${signature}`,
      size_bytes: bytes,
    };
  }));
}

async function companyNaming(db: SupabaseClient, companyId: string): Promise<CompanyNaming> {
  const company = unwrapOptional<CompanyNaming>(
    await db.from("companies").select("name,timezone,locked_at").eq("id", companyId).maybeSingle(),
    "company name lookup",
  );
  return company ?? { name: "Loonext", timezone: null, locked_at: null };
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
