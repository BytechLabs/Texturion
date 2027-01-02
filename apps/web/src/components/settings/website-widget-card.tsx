"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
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
import { ApiError } from "@/lib/api/error";

/** The select's value for "not chosen". Radix draws an empty string as a blank box. */
const DEFAULT_LINE = "default";

/** widget.js draws this where no colour was picked. */
const DEFAULT_COLOR = "#1f2421";

/**
 * #232: the line of code an owner pastes into their own website, behind one row. The key
 * is asked for when the row is opened, because every member loads this page.
 */
export function WebsiteWidgetCard({ appOrigin }: { appOrigin: string }) {
  const t = useT();
  const [opened, setOpened] = useState<"code" | "look" | "replace" | null>(null);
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
            onLook={() => setOpened("look")}
            onReplace={() => setOpened("replace")}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={opened === "look"} onOpenChange={() => setOpened("code")}>
        <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t("settings.widgetLookTitle")}</DialogTitle>
          </DialogHeader>
          <WidgetLook onSaved={() => setOpened("code")} />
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

/** The real button on a stand-in page, with the two things a business can choose about it. */
function WidgetLook({ onSaved }: { onSaved: () => void }) {
  const t = useT();
  const company = useCompany();
  const update = useUpdateCompany();
  const [color, setColor] = useState(company.data?.widget_color ?? DEFAULT_COLOR);
  const [side, setSide] = useState<"left" | "right">(company.data?.widget_side ?? "right");
  // Dragging through the colours would load the page once for each of them.
  const [drawn, setDrawn] = useState(color);
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(color), 250);
    return () => clearTimeout(timer);
  }, [color]);
  const look = new URLSearchParams({ lang: company.data?.locale ?? "en", color: drawn, side });

  return (
    <div className="min-w-0 space-y-4">
      <iframe
        src={`/widget-preview?${look.toString()}`}
        title={t("settings.widgetLookTitle")}
        sandbox="allow-scripts"
        // Tall enough for the panel the button opens, where the screen is.
        className="h-[min(33rem,50dvh)] w-full rounded-app-card border border-app-line bg-app-inset"
      />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <label className="flex items-center gap-3 text-sm font-medium">
          {t("settings.widgetColor")}
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
            className="h-11 w-16 cursor-pointer rounded-lg border border-app-line bg-transparent p-1"
          />
        </label>
        <div className="flex items-center gap-3 text-sm font-medium">
          {t("settings.widgetSide")}
          <SegmentedControl
            ariaLabel={t("settings.widgetSide")}
            size="sm"
            value={side}
            onChange={setSide}
            options={[
              { value: "left", label: t("settings.widgetSideLeft") },
              { value: "right", label: t("settings.widgetSideRight") },
            ]}
          />
        </div>
      </div>
      <Button
        className="w-full"
        disabled={update.isPending}
        onClick={() =>
          update.mutate(
            {
              widget_color: color === DEFAULT_COLOR ? null : color,
              widget_side: side === "right" ? null : side,
            },
            {
              onSuccess: () => {
                toast.success(t("settings.widgetLookSaved"));
                onSaved();
              },
              onError: (error) =>
                toast.error(error instanceof ApiError ? error.message : t("settings.widgetLineFailed")),
            },
          )
        }
      >
        {t("common.save")}
      </Button>
    </div>
  );
}

function WidgetCode({
  appOrigin,
  onLook,
  onReplace,
}: {
  appOrigin: string;
  onLook: () => void;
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
    company.data?.widget_color,
    company.data?.widget_side,
  );
  // To whoever looks after the website, which is seldom the person on this page.
  const email = `mailto:?subject=${encodeURIComponent(t("settings.widgetEmailSubject"))}&body=${encodeURIComponent(
    [t("settings.widgetEmailAsk"), snippet, t("settings.widgetEmailWhy")].join("\r\n\r\n"),
  )}`;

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
      <ItemRow
        className="-my-3"
        title={t("settings.widgetLook")}
        value={
          <span
            className="block size-5 rounded-full border border-app-line"
            style={{ backgroundColor: company.data?.widget_color ?? DEFAULT_COLOR }}
          />
        }
        onOpen={onLook}
      />
      <p className="text-sm">{t("settings.widgetPaste")}</p>
      {/* It wraps at the spaces and scrolls past them, so it can be copied by hand. */}
      <pre className="rounded-app-card border border-app-line bg-app-inset p-3 text-xs leading-relaxed">
        <code className="whitespace-pre-wrap [overflow-wrap:anywhere]">{snippet}</code>
      </pre>
      <div className="flex flex-wrap gap-2 max-sm:[&>button]:px-2">
        <Button size="sm" onClick={() => { void copy(); }}>{t("settings.widgetCopy")}</Button>
        <Button variant="outline" size="sm" asChild>
          <a href={email}>{t("settings.widgetEmail")}</a>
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
