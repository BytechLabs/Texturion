"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocale, useT } from "@/i18n/provider";
import {
  useCompany,
  useRotateWidgetKey,
  useUpdateCompany,
  useWidgetKey,
} from "@/lib/api/companies";
import { useNumbers } from "@/lib/api/numbers";
import { offeredBesideDefault } from "@/lib/default-choice";
import { formatPhone } from "@/lib/format/phone";
import { widgetSnippet } from "@/lib/marketing/widget-snippet";

/** The select's value for "not chosen". Radix draws an empty string as a blank box. */
const DEFAULT_LINE = "default";

/**
 * #232: the line of code an owner pastes into their own website, behind one row. The key
 * is asked for when the row is opened, because every member loads this page.
 */
export function WebsiteWidgetCard({ appOrigin }: { appOrigin: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [opened, setOpened] = useState<"code" | "preview" | "replace" | null>(null);
  const rotate = useRotateWidgetKey();

  return (
    <div id="website-widget">
      <ItemRow title={t("settings.widgetTitle")} onOpen={() => setOpened("code")} />
      <Dialog open={opened === "code"} onOpenChange={() => setOpened(null)}>
        <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t("settings.widgetTitle")}</DialogTitle>
          </DialogHeader>
          <WidgetCode
            appOrigin={appOrigin}
            onPreview={() => setOpened("preview")}
            onReplace={() => setOpened("replace")}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={opened === "preview"} onOpenChange={() => setOpened("code")}>
        <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t("settings.widgetPreviewTitle")}</DialogTitle>
          </DialogHeader>
          <iframe
            src={`/widget-preview?lang=${locale}`}
            title={t("settings.widgetPreviewTitle")}
            sandbox="allow-scripts"
            // Tall enough for the panel the button opens.
            className="h-[33rem] w-full rounded-app-card border border-app-line bg-app-inset"
          />
        </DialogContent>
      </Dialog>
      {/* Every site that carries the old code loses its button, so it asks first. */}
      <ConfirmDialog
        open={opened === "replace"}
        onOpenChange={() => setOpened("code")}
        title={t("settings.widgetRotate")}
        description={t("settings.widgetRotateWarning")}
        confirmLabel={t("settings.widgetRotateConfirm")}
        pending={rotate.isPending}
        onConfirm={() =>
          rotate.mutate(undefined, {
            onSuccess: () => {
              setOpened("code");
              toast.success(t("settings.widgetRotated"));
            },
            onError: () => toast.error(t("settings.widgetRotateFailed")),
          })
        }
      />
    </div>
  );
}

function WidgetCode({
  appOrigin,
  onPreview,
  onReplace,
}: {
  appOrigin: string;
  onPreview: () => void;
  onReplace: () => void;
}) {
  const t = useT();
  const key = useWidgetKey(true);
  const company = useCompany();

  if (key.isPending) return <Skeleton className="h-40 w-full" />;
  if (key.isError) return <LoadError onRetry={() => void key.refetch()} />;

  const snippet = widgetSnippet(
    appOrigin,
    key.data.widget_key,
    company.data?.locale ?? undefined,
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      toast.success(t("settings.widgetCopied"));
    } catch {
      toast.error(t("settings.widgetCopyFailed"));
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>{t("settings.widgetStepCopy")}</li>
        <li>{t("settings.widgetStepPaste")}</li>
        <li>{t("settings.widgetStepSave")}</li>
      </ol>
      {/* It wraps at the spaces and scrolls past them, so it can be copied by hand. */}
      <pre className="rounded-app-card border border-app-line bg-app-inset p-3 text-xs leading-relaxed">
        <code className="whitespace-pre-wrap [overflow-wrap:anywhere]">{snippet}</code>
      </pre>
      <div className="flex flex-wrap gap-2 max-sm:[&>button]:px-2">
        <Button size="sm" onClick={() => { void copy(); }}>{t("settings.widgetCopy")}</Button>
        <Button variant="outline" size="sm" onClick={onPreview}>
          {t("settings.widgetPreviewOpen")}
        </Button>
        {/* Away from the two that change nothing. */}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto text-destructive hover:text-destructive"
          onClick={onReplace}
        >
          {t("settings.widgetRotate")}
        </Button>
      </div>
      <WidgetLine />
    </div>
  );
}

/** Which number website messages land on. Not a question for a workspace with one. */
function WidgetLine() {
  const t = useT();
  const company = useCompany();
  const numbers = useNumbers();
  const update = useUpdateCompany();
  const routable = (numbers.data?.data ?? []).filter(
    (number) => number.status === "active" && number.number_e164,
  );
  // The server's default is the oldest active number, and the list arrives oldest first.
  const [first] = routable;
  if (first === undefined || routable.length < 2) return null;
  const chosen = company.data?.widget_number_id ?? null;

  return (
    <div className="space-y-1.5">
      <label htmlFor="widget-line" className="block text-sm font-medium">
        {t("settings.widgetLineLabel")}
      </label>
      <SimpleSelect
        id="widget-line"
        className="w-full"
        value={chosen ?? DEFAULT_LINE}
        disabled={update.isPending}
        onValueChange={(value) => {
          update.mutate(
            { widget_number_id: value === DEFAULT_LINE ? null : value },
            {
              onSuccess: () => toast.success(t("settings.widgetLineSaved")),
              onError: () => toast.error(t("settings.widgetLineFailed")),
            },
          );
        }}
        options={[
          {
            value: DEFAULT_LINE,
            copyValue: first.number_e164,
            label: t("settings.widgetLineDefaultNamed", {
              number: formatPhone(first.number_e164 ?? ""),
            }),
          },
          ...routable
            .filter((number) => offeredBesideDefault(number.id, first.id, chosen))
            .map((number) => ({
              value: number.id,
              label: formatPhone(number.number_e164 ?? ""),
              copyValue: number.number_e164,
            })),
        ]}
      />
    </div>
  );
}
