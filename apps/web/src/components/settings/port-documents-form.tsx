"use client";

import { Check, FileText, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { CANADIAN_LOA_TEMPLATE_URL } from "@/components/porting/copy";
import { RefusedHelp } from "@/components/settings/rejection-notice";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import type { useUploadPortDocuments } from "@/lib/api/porting";
import type { PortRequest } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const MAX_BYTES = 10 * 1024 * 1024;

/** One labeled file slot — shared with the text-enablement documents form. */
export function FileField({
  id,
  label,
  hint,
  refusedHelp,
  filename,
  uploaded,
  onFile,
  accept = ACCEPT,
  buttonName,
  onReplace,
  isReplacing = false,
  disabled = false,
}: {
  id: string;
  label: string;
  hint?: string;
  /** What to do about the last file, when it was turned down. */
  refusedHelp?: string;
  filename: string | null;
  uploaded: boolean;
  onFile: (file: File | null) => void;
  /** Input accept filter; defaults to the porting PDF/PNG/JPEG set. */
  accept?: string;
  /** What a form that opens at this file finds its button by. */
  buttonName?: string;
  /** What Replace does, for a form that first says what the new file has to be. */
  onReplace?: () => void;
  /** Replace was pressed, so the button now chooses the file. */
  isReplacing?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const offersReplace = !isReplacing && (filename !== null || uploaded);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div
        className={cn(
          "flex items-center gap-3 rounded-lg border px-4 py-3",
          uploaded ? "border-success/30 bg-success/5" : "border-border bg-card",
          refusedHelp && "border-destructive",
        )}
      >
        {uploaded ? (
          <Check className="size-4 shrink-0 text-success" strokeWidth={2} aria-hidden />
        ) : (
          <FileText
            className="size-4 shrink-0 text-muted-foreground"
            strokeWidth={1.75}
            aria-hidden
          />
        )}
        <span className="min-w-0 flex-1 truncate text-sm">
          {filename || (uploaded ? (
            t("settingsMore.portDocOnFile")
          ) : (
            <span className="text-muted-foreground">
              {t("settingsMore.portDocNoFile")}
            </span>
          ))}
        </span>
        <Button
          type="button"
          name={buttonName}
          disabled={disabled}
          variant="outline"
          size="sm"
          // Name the field the button belongs to — a form has two otherwise
          // identical "Choose"/"Replace" buttons (LOA + bill).
          aria-describedby={refusedHelp ? `${id}-help` : undefined}
          aria-label={
            offersReplace
              ? t("settingsMore.portDocReplaceAria", { label })
              : t("settingsMore.portDocChooseAria", { label })
          }
          onClick={() =>
            offersReplace && onReplace ? onReplace() : inputRef.current?.click()
          }
        >
          <Upload className="size-4" aria-hidden />
          {offersReplace
            ? t("settingsMore.portDocReplace")
            : t("settingsMore.portDocChoose")}
        </Button>
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        />
      </div>
      {refusedHelp && <RefusedHelp id={`${id}-help`}>{refusedHelp}</RefusedHelp>}
      {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const DOCUMENT_KINDS = ["loa", "invoice"] as const;
type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** The names of the files sent since the page opened. */
export type SentDocuments = Partial<Record<DocumentKind, string>>;

/** Whether we hold a file the carrier may still accept: a refused one has to be sent again. */
export function hasUsableDocument(
  port: PortRequest,
  kind: DocumentKind,
  sent: SentDocuments,
  isRefused: boolean,
): boolean {
  const isHeld = kind === "loa" ? port.has_loa : port.has_invoice;
  return isHeld && (!isRefused || sent[kind] !== undefined);
}

/**
 * The signed authorization and the bill a transfer needs (PORTING.md §3.2). A file is
 * sent as soon as it is chosen, so one can be replaced without touching the rest. The
 * caller owns the upload, to hold its own button back while one is on its way.
 */
export function PortDocuments({
  port,
  upload,
  sent,
  onSent,
  fixes,
  kinds = DOCUMENT_KINDS,
}: {
  port: PortRequest;
  upload: ReturnType<typeof useUploadPortDocuments>;
  sent: SentDocuments;
  onSent: (sent: SentDocuments) => void;
  /** What to do about a file the carrier turned down, by the field it names. */
  fixes?: ReadonlyMap<string, string>;
  kinds?: readonly DocumentKind[];
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<DocumentKind | null>(null);
  const [sending, setSending] = useState<DocumentKind | null>(null);
  const isCanadian = port.country === "CA";

  const fixFor = (kind: DocumentKind) =>
    sent[kind] === undefined ? fixes?.get(kind) : undefined;
  const isUsable = (kind: DocumentKind) =>
    hasUsableDocument(port, kind, sent, fixFor(kind) !== undefined);
  // What a file has to be is for whoever is about to look for one.
  const choosing = kinds.filter((kind) => !isUsable(kind) || replacing === kind);

  async function onFile(kind: DocumentKind, file: File | null) {
    if (!file) return;
    setError(null);
    if (file.size === 0 || file.size > MAX_BYTES) {
      setError(t("settingsMore.portDocSizeError"));
      return;
    }
    setSending(kind);
    try {
      await upload.mutateAsync({ [kind]: file });
      onSent({ ...sent, [kind]: file.name });
      setReplacing(null);
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("settingsMore.portDocUploadFailed"),
      );
    } finally {
      setSending(null);
    }
  }

  const slot = (kind: DocumentKind, label: MessageKey, hint: MessageKey) => {
    const fix = fixFor(kind);
    return (
      <FileField
        id={`${kind}-${port.id}`}
        label={t(label)}
        hint={isUsable(kind) || fix ? undefined : t(hint)}
        refusedHelp={fix}
        filename={sent[kind] ?? null}
        uploaded={isUsable(kind)}
        onFile={(file) => void onFile(kind, file)}
        buttonName={kind}
        onReplace={() => setReplacing(kind)}
        isReplacing={replacing === kind}
        disabled={upload.isPending}
      />
    );
  };

  return (
    <div className="space-y-4">
      {kinds.includes("loa") &&
        slot(
          "loa",
          "settingsMore.portDocLoaLabel",
          isCanadian ? "settingsMore.portHintLoaCa" : "settingsMore.portHintLoa",
        )}
      {isCanadian && choosing.includes("loa") && (
        <a
          href={CANADIAN_LOA_TEMPLATE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block text-[13px] font-medium text-primary underline underline-offset-4"
        >
          {t("settingsMore.portDocCaTemplate")}
        </a>
      )}
      {kinds.includes("invoice") &&
        slot("invoice", "settingsMore.portDocInvoiceLabel", "settingsMore.portHintInvoice")}
      <p className="text-[13px] text-muted-foreground empty:hidden" aria-live="polite">
        {sending && t("settingsMore.portDocUploading")}
        {!sending && choosing.length > 0 && t("settingsMore.portDocsNote")}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
