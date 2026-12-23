import { mmsFileExtension } from "@loonext/shared";

/** The name to save a file under: its own, or one with the right extension. */
export function attachmentFileName(file: {
  file_name?: string | null;
  content_type: string | null;
}): string {
  if (file.file_name) return file.file_name;
  const extension = mmsFileExtension(file.content_type);
  return extension ? `attachment.${extension}` : "attachment";
}

export function attachmentDownloadUrl(signedUrl: string, fileName: string): string {
  const url = new URL(signedUrl);
  // Storage uses Content-Disposition for cross-origin downloads.
  url.searchParams.set("download", fileName);
  return url.href;
}

export function downloadAttachment(signedUrl: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = attachmentDownloadUrl(signedUrl, fileName);
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}
