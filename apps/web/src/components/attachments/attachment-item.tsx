"use client";

import { LoadError } from "@/components/ui/load-error";
import {
  FileText,
  ImageOff,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { RecordContextMenu, RecordHoverMenu } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import {
  openWithFreshUrl,
  useAttachmentUrl,
  useReportAttachment,
} from "@/lib/api/attachments";
import { heldReason } from "@/lib/attachments/held";
import { Timestamp } from "@/components/ui/timestamp";
import type { RecordAction } from "@/lib/record-actions/types";
import { cn } from "@/lib/utils";

import { useThumbnailReveal, VideoRowStill } from "@/components/thread/attachment-image";
import { AttachmentViewer } from "@/components/thread/attachment-viewer";
import { attachmentFileName } from "@/lib/attachments/download";

import { attachmentLabel, isImageAttachment, isVideoAttachment } from './derived-attachments';
import type { AttachmentLike } from './derived-attachments';

// Re-exported for existing importers; the pure logic lives in
// derived-attachments.ts so it unit-tests without React.
export { attachmentLabel, isImageAttachment } from "./derived-attachments";
export type { AttachmentLike } from "./derived-attachments";

/**
 * One attachment row (D19 / D28 / APP-FEATURES-V2 §2.5). Images render a
 * small blur-up preview that opens a signed-URL lightbox, a video plays; every other type
 * (PDF, doc, csv, zip…) is a calm file chip whose name links to a freshly
 * signed download URL. The signed URL is minted on demand from
 * `GET /v1/attachments/:id/url` (one route, three sources — generic AND MMS
 * ids), so this row renders generic note/task rows and the D28 derived task
 * union alike; it only needs the `AttachmentLike` columns.
 *
 * `meta`, when supplied, is a short origin tag appended to the sub-line
 * (Message / Note / Legacy in the task drawer). Pressing the row opens the file;
 * holding it, or right-clicking, offers what else it can do. `onRemove` puts a
 * delete there (the D30 free-space path): callers gate it to rows the API can
 * actually delete (generic only, never MMS).
 */
export function AttachmentItem({
  attachment,
  meta,
  onRemove,
}: {
  attachment: AttachmentLike;
  meta?: string;
  onRemove?: () => void;
}) {
  const t = useT();
  const [reporting, setReporting] = useState(false);
  const label = attachmentLabel(attachment);
  const Row = isImageAttachment(attachment)
    ? ImageAttachmentRow
    : (isVideoAttachment(attachment) ? VideoAttachmentRow : FileAttachmentRow);
  const row = <Row attachment={attachment} meta={meta} />;

  // #317: reporting is on every attachment, not only the deletable ones. It matters
  // most for the files nobody here chose, like a customer's texted-in photo.
  const actions: RecordAction[] = [
    { id: "report", label: t("misc.reportFile"), icon: ShieldAlert, group: "primary", allowed: true, onSelect: () => setReporting(true) },
    { id: "delete", label: t("common.delete"), icon: Trash2, group: "danger", destructive: true, allowed: onRemove !== undefined, onSelect: onRemove },
  ];
  return (
    <>
      <RecordContextMenu actions={actions}>
        <div className="group/message relative">
          {row}
          <span className="absolute right-2 top-1/2 -translate-y-1/2">
            <RecordHoverMenu actions={actions} label={t("misc.attachmentActionsAria", { name: label })} />
          </span>
        </div>
      </RecordContextMenu>
      <ReportFileDialog file={reporting ? attachment : null} onClose={() => setReporting(false)} />
    </>
  );
}

/**
 * #317: the file was reported, so it is on hold for the whole workspace.
 *
 * This is NOT the generic error row. The distinction is the point: a failed
 * mint is "try again", and a hold is "somebody stopped this on purpose".
 * Offering Retry here would invite a crew member to keep tapping at a thing
 * that is working exactly as intended, and — worse — read as a glitch rather
 * than as a decision a teammate made.
 */
function HeldRow({ label, reason }: { label: string; reason: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-app-amber-line bg-app-amber-bg px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-app-amber-bg text-app-amber">
        <ShieldAlert className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-app-amber-ink">{label}</span>
        <span className="block text-[11px] leading-[1.5] text-app-amber-ink/80">
          {reason}
        </span>
      </span>
    </div>
  );
}

/** Asks before a file is held for everybody. One dialog, opened from a row's menu or a photo's. */
export function ReportFileDialog({ file, onClose }: { file: AttachmentLike | null; onClose: () => void }) {
  const t = useT();
  const report = useReportAttachment();
  return (
    <ConfirmDialog
      open={file !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("misc.reportFileTitle")}
      description={
        <>
          {t("misc.reportFileBodyBefore")}{" "}
          <span className="text-foreground">{file && attachmentLabel(file)}</span>{" "}
          {t("misc.reportFileBodyAfter")}
        </>
      }
      confirmLabel={t("misc.reportFileAction")}
      pendingLabel={t("misc.reportingFile")}
      pending={report.isPending}
      onConfirm={() => { if (file) report.mutate({ attachmentId: file.id }, { onSuccess: onClose }); }}
    >
      {report.isError && <p className="text-sm text-destructive">{report.error.message}</p>}
    </ConfirmDialog>
  );
}

function ImageAttachmentRow({
  attachment,
  meta,
}: {
  attachment: AttachmentLike;
  meta?: string;
}) {
  // #240: the 40px chip gets the preview; the lightbox gets the original, only
  // once it is opened, and only when the chip was a preview. `size` below stays
  // the ORIGINAL's: it is what "12.4 MB" means to somebody deciding whether to
  // open it on mobile data.
  const t = useT();
  const url = useAttachmentUrl(attachment.id);
  const { loaded, onLoad } = useThumbnailReveal(url.data?.url);
  const [open, setOpen] = useState(false);
  const fullSize = useAttachmentUrl(
    attachment.id,
    open && url.data?.variant !== "original",
    "original",
  );
  const label = attachmentLabel(attachment);

  const imageHeld = heldReason(url.error);
  if (imageHeld) return <HeldRow label={label} reason={imageHeld} />;

  if (url.isError) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-muted-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
          <ImageOff className="size-4" strokeWidth={1.75} aria-hidden />
        </span>
        <LoadError
          variant="inline"
          message={t("misc.attachmentFileLoadFailed", { name: label })}
          onRetry={() => void url.refetch()}
          className="min-w-0 flex-1 justify-between"
        />
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!loaded}
        aria-label={t("misc.attachmentOpenAria", { name: label })}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors duration-150 ease-out hover:bg-app-hover disabled:cursor-default md:pr-10"
      >
        <span className="relative size-10 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
          {!loaded && (
            <span aria-hidden className="absolute inset-0 animate-pulse bg-muted" />
          )}
          {url.data && (
            // Signed Supabase Storage URL — unoptimized target, short-lived URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={url.data.url}
              alt=""
              decoding="async"
              onLoad={onLoad}
              className={cn(
                "size-full object-cover transition-[opacity,filter] duration-200 ease-out",
                loaded ? "opacity-100 blur-0" : "opacity-0 blur-sm",
              )}
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-foreground">{label}</span>
          <span className="block text-[11px] tabular-nums text-muted-foreground">
            {meta && `${meta}, `}
            <Timestamp at={attachment.created_at} style="short" />
          </span>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-[92vw] border-none bg-transparent shadow-none sm:max-w-3xl"
          bodyClassName="p-0"
        >
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {/* The original once it lands, the already-cached preview until then,
              so the picture is on screen the instant the dialog is. */}
          {(fullSize.data ?? url.data) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={(fullSize.data ?? url.data)!.url}
              alt={label}
              className="max-h-[85vh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Only its still is fetched before somebody plays it: a video is the heaviest file a note has. */
function VideoAttachmentRow({ attachment, meta }: { attachment: AttachmentLike; meta?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = attachment.has_preview ? t("thread.mediaVideo") : attachmentLabel(attachment);
  const url = useAttachmentUrl(attachment.id, attachment.has_preview === true);
  const preview = url.data?.variant === "preview" ? url.data.url : undefined;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("misc.attachmentPlayAria", { name: label })}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover md:pr-10"
      >
        <VideoRowStill src={preview} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-foreground">{label}</span>
          <span className="block text-[11px] tabular-nums text-muted-foreground">
            {meta && `${meta}, `}
            <Timestamp at={attachment.created_at} style="short" />
          </span>
        </span>
      </button>
      {open && (
        <AttachmentViewer
          id={attachment.id}
          kind="video"
          label={label}
          fileName={attachmentFileName(attachment)}
          preview={preview}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function FileAttachmentRow({
  attachment,
  meta,
}: {
  attachment: AttachmentLike;
  meta?: string;
}) {
  // #240: a download hands over the FILE. Nothing here has a preview today —
  // this row is PDFs and documents, which never get one — but asking for the
  // original explicitly is what keeps that true if the rule ever widens: a
  // download that quietly saved a thumbnail would be a silent data loss.
  const t = useT();
  const url = useAttachmentUrl(attachment.id, true, "original");
  const label = attachmentLabel(attachment);

  const fileHeld = heldReason(url.error);
  if (fileHeld) return <HeldRow label={label} reason={fileHeld} />;

  if (url.isError) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-muted-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
          <FileText className="size-4" strokeWidth={1.75} aria-hidden />
        </span>
        <LoadError
          variant="inline"
          message={t("misc.attachmentFileLoadFailed", { name: label })}
          onRetry={() => void url.refetch()}
          className="min-w-0 flex-1 justify-between"
        />
      </div>
    );
  }

  // While the signed URL is loading the chip is a non-interactive placeholder;
  // once minted it becomes a real download link (opens in a new tab / saves).
  const href = url.data?.url;
  const inner = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <FileText className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{label}</span>
        <span className="block text-[11px] tabular-nums text-muted-foreground">
          {meta && `${meta}, `}
          <Timestamp at={attachment.created_at} style="short" />
        </span>
      </span>
    </>
  );

  const className =
    "flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 transition-colors duration-150 ease-out md:pr-10";

  if (!href) {
    return (
      <div className={cn(className, "opacity-70")} aria-busy>
        {inner}
      </div>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      download={attachment.file_name ?? undefined}
      onClick={(event) => openWithFreshUrl(event, url)}
      aria-label={t("misc.attachmentDownloadAria", { name: label })}
      className={cn(className, "hover:bg-app-hover")}
    >
      {inner}
    </a>
  );
}
